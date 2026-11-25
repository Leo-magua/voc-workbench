import { createHash } from 'node:crypto';
import { batchCount, clockStart, fetchMock, initialConfig, recipients, tickMs } from './mock.mjs';
import { evaluate, extract, mapResult, weeklyReports } from './pipeline.mjs';

export class InputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function newWorkspace() {
  return runNext({
    clock: clockStart,
    cursor: 0,
    cache: [],
    runs: [],
    outbox: [],
    currentVersion: 1,
    versions: [{ id: 1, parent: null, time: clockStart, reason: '初始通用定义', config: initialConfig }],
    feedback: [],
  });
}

export function runNext(state) {
  if (state.cursor >= batchCount) throw new InputError('Mock 批次已全部运行。', 409);
  const time = new Date(Date.parse(state.clock) + tickMs).toISOString();
  const batch = fetchMock(state.cursor, time);
  const cached = new Set(state.cache.map(({ id }) => id));
  const newEvents = batch.filter(({ id }) => {
    if (cached.has(id)) return false;
    cached.add(id);
    return true;
  });
  const cache = [...state.cache, ...newEvents];
  const version = state.versions.find(({ id }) => id === state.currentVersion);
  const id = state.runs.length + 1;
  const results = newEvents.map((event) => extract(event, version.config.rules));
  const deliveries = results.flatMap((result, index) =>
    mapResult(newEvents[index], result, version.config.mappings));
  const outbox = deliveries.map((delivery, index) => ({
    ...delivery,
    id: id + '-' + (index + 1),
    runId: id,
    time,
    version: version.id,
  }));

  return {
    ...state,
    clock: time,
    cursor: state.cursor + 1,
    cache,
    outbox: [...state.outbox, ...outbox],
    runs: [...state.runs, {
      id, time, version: version.id,
      pulled: batch.length,
      duplicates: batch.length - newEvents.length,
      eventIds: newEvents.map(({ id: eventId }) => eventId),
      results, deliveries,
    }],
  };
}

function requiredText(value, label, max) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new InputError(label + '不能为空，最多 ' + max + ' 个字符。');
  }
  return value.trim();
}

export function reextractRecords(state, input) {
  if (!Array.isArray(input.ids) || !input.ids.length) throw new InputError('请先勾选要重新提炼的数据。');
  const ids = new Set(input.ids);
  const records = state.cache.filter(({ id }) => ids.has(id));
  if (records.length !== ids.size) throw new InputError('所选数据已变化，请刷新后再试。', 409);
  const { id: version, config } = state.versions.find(({ id }) => id === state.currentVersion);
  const results = records.map((record) => {
    const { eventId, ruleIds } = extract(record, config.rules);
    return [eventId, { version, ruleIds }];
  });
  return { ...state, reextracted: { ...state.reextracted, ...Object.fromEntries(results) } };
}

export function saveRecordNote(state, input) {
  if (!state.cache.some(({ id }) => id === input.id)) throw new InputError('找不到所选原始数据。', 404);
  if (typeof input.note !== 'string' || input.note.length > 500) throw new InputError('反馈最多 500 个字符。');
  const recordNotes = { ...state.recordNotes };
  const note = input.note.trim();
  if (note) recordNotes[input.id] = note;
  else delete recordNotes[input.id];
  return { ...state, recordNotes };
}

function keywords(value) {
  if (!Array.isArray(value) || value.length > 50) throw new InputError('每组关键词最多 50 个。');
  return [...new Set(value.map((word) => requiredText(word, '关键词', 80)))];
}

function validateConfig(config) {
  if (!Array.isArray(config?.rules) || !Array.isArray(config.mappings)
      || config.rules.length !== initialConfig.rules.length || config.mappings.length !== recipients.length) {
    throw new InputError('草稿需要包含全部通用定义和个人映射。');
  }
  const rules = initialConfig.rules.map(({ id }) => {
    const rule = config.rules.find((item) => item?.id === id);
    if (!rule) throw new InputError('草稿缺少通用定义。');
    return {
      id,
      label: requiredText(rule.label, '分类名称', 40),
      include: keywords(rule.include),
      exclude: keywords(rule.exclude),
    };
  });
  const mappings = recipients.map(({ id: recipientId }) => {
    const mapping = config.mappings.find((item) => item?.recipientId === recipientId);
    if (!mapping || !Array.isArray(mapping.ruleIds)
        || mapping.ruleIds.some((ruleId) => !rules.some(({ id }) => id === ruleId))
        || !['全部', '桌面端', '网页端', '移动端'].includes(mapping.platform)) {
      throw new InputError('草稿中存在无效的个人映射。');
    }
    return {
      recipientId,
      ruleIds: rules.map(({ id }) => id).filter((id) => mapping.ruleIds.includes(id)),
      platform: mapping.platform,
    };
  });
  return { rules, mappings };
}

export function compareDraft(state, input, sampleIds = state.cache.map(({ id }) => id)) {
  if (input.baseVersion !== state.currentVersion) {
    throw new InputError('生效版本已改变，请载入当前版本后再回放。', 409);
  }
  if (!Array.isArray(sampleIds) || !sampleIds.length || new Set(sampleIds).size !== sampleIds.length) {
    throw new InputError('没有可回放的有效样本。');
  }
  const events = sampleIds.map((id) => state.cache.find((event) => event.id === id));
  if (events.some((event) => !event)) throw new InputError('回放样本发生变化，请重新回放。', 409);
  const baseline = state.versions.find(({ id }) => id === state.currentVersion);
  const config = validateConfig(input.config);
  const result = evaluate(events, baseline.config, config);
  const fingerprint = createHash('sha256')
    .update(JSON.stringify({ baseVersion: baseline.id, config, sampleIds }))
    .digest('hex');
  return { ...result, baseline: baseline.id, config, fingerprint };
}

export function addFeedback(state, input) {
  const run = state.runs.find(({ id }) => id === input.runId);
  if (!run?.eventIds.includes(input.eventId)) throw new InputError('反馈需要关联一条已处理的样本。');
  if (!initialConfig.rules.some(({ id }) => id === input.ruleId)
      || !recipients.some(({ id }) => id === input.recipientId)
      || !['漏提', '误提', '映射调整'].includes(input.kind)) {
    throw new InputError('请选择有效的反馈类型、通用定义和使用方。');
  }
  const item = {
    id: state.feedback.length + 1,
    runId: run.id,
    eventId: input.eventId,
    version: run.version,
    ruleId: input.ruleId,
    recipientId: input.recipientId,
    kind: input.kind,
    note: requiredText(input.note, '反馈说明', 300),
    deliveryId: state.outbox.find((item) => item.runId === run.id && item.eventId === input.eventId
      && item.recipientId === input.recipientId && item.ruleId === input.ruleId)?.id ?? null,
    resolvedIn: null,
  };
  return { ...state, feedback: [...state.feedback, item] };
}

export function publishDraft(state, input) {
  const replay = compareDraft(state, input, input.sampleIds);
  if (input.fingerprint !== replay.fingerprint) {
    throw new InputError('草稿或回放样本已改变，请重新运行回放。', 409);
  }
  const feedbackIds = input.feedbackIds ?? [];
  if (!Array.isArray(feedbackIds) || feedbackIds.some((id) =>
    !state.feedback.some((item) => item.id === id && item.resolvedIn === null))) {
    throw new InputError('已选反馈发生变化，请重新选择。', 409);
  }

  const { config, ...evaluation } = replay;
  const id = state.versions.at(-1).id + 1;
  const version = {
    id, parent: state.currentVersion, time: state.clock,
    reason: requiredText(input.reason, '变更说明', 200),
    config, replay: evaluation, feedbackIds: [...new Set(feedbackIds)],
  };
  return {
    ...state,
    currentVersion: id,
    versions: [...state.versions, version],
    feedback: state.feedback.map((item) =>
      feedbackIds.includes(item.id) ? { ...item, resolvedIn: id } : item),
  };
}

export function snapshot(state) {
  return { ...state, recipients, batchCount, reports: weeklyReports(state.outbox) };
}
