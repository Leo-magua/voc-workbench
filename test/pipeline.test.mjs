import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extract, weekStart } from '../src/pipeline.mjs';
import { addFeedback, compareDraft, newWorkspace, publishDraft, runNext, snapshot } from '../src/workspace.mjs';

function candidate(state) {
  const config = structuredClone(state.versions.at(-1).config);
  config.rules.find(({ id }) => id === 'audio').include.push('回声');
  config.rules.find(({ id }) => id === 'crash').exclude.push('没有再闪退', '没再闪退');
  return { baseVersion: state.currentVersion, config };
}

test('new data is cached once, extracted once and then mapped by scope', () => {
  const first = newWorkspace();
  assert.equal(first.cache.length, 8);
  assert.equal(first.outbox.length, 6);
  assert.equal(first.outbox.some(({ eventId }) => eventId === 'VOC-1021'), false);
  const shared = first.runs[0].results.find(({ eventId }) => eventId === 'VOC-1025');
  assert.deepEqual(shared.ruleIds, ['audio', 'slow']);
  const second = runNext(first);
  assert.equal(second.runs[1].duplicates, 1);
  assert.equal(second.runs[1].eventIds.length, 5);
  assert.equal(second.outbox.filter(({ eventId }) => eventId === 'VOC-1019').length, 1);

  const third = runNext(second);
  const fourth = runNext(third);
  assert.equal(fourth.runs[3].eventIds.length, 0);
  assert.equal(fourth.outbox.length, third.outbox.length);
  const final = snapshot(runNext(fourth));
  assert.equal(final.cursor, final.batchCount);
  assert.equal(final.cache.length, 20);
  assert.equal(final.reports.reduce((total, report) => total + report.messages.length, 0), final.outbox.length);
  assert.throws(() => runNext(final), /全部运行/);
});

test('feedback changes are replayed on the same sample and activated next run', () => {
  const original = newWorkspace();
  const withFeedback = addFeedback(original, {
    runId: 1, eventId: 'VOC-1018', ruleId: 'audio', recipientId: 'audio', kind: '漏提', note: '应识别会议回声',
  });
  const duplicateFeedback = addFeedback(withFeedback, {
    runId: 1, eventId: 'VOC-1020', ruleId: 'crash', recipientId: 'quality', kind: '误提', note: '问题已修复',
  });
  assert.equal(duplicateFeedback.feedback[1].deliveryId,
    original.outbox.find(({ eventId }) => eventId === 'VOC-1020').id);
  const draft = candidate(duplicateFeedback);
  const preview = compareDraft(duplicateFeedback, draft);
  assert.deepEqual(preview.summary, {
    before: { truePositive: 6, falsePositive: 1, falseNegative: 1 },
    after: { truePositive: 7, falsePositive: 0, falseNegative: 0 },
    changed: 2,
  });
  assert.equal(duplicateFeedback.outbox.length, original.outbox.length);
  const published = publishDraft(duplicateFeedback, { ...draft, ...preview, reason: '修正音频和闪退判定', feedbackIds: [1, 2] });
  assert.equal(published.currentVersion, 2);
  assert.equal(published.feedback[0].resolvedIn, 2);
  assert.deepEqual(published.runs, original.runs);
  assert.deepEqual(published.outbox, original.outbox);
  const next = runNext(published);
  assert.equal(next.runs[1].version, 2);
  assert.equal(next.outbox.some(({ eventId, recipientId }) => eventId === 'VOC-1026' && recipientId === 'audio'), true);
  assert.equal(next.outbox.some(({ eventId }) => eventId === 'VOC-1027'), false);
  assert.deepEqual(next.versions[1].replay.sampleIds, preview.sampleIds);
  assert.throws(() => compareDraft(next, draft), /生效版本已改变/);
  const oldConfig = compareDraft(next, { baseVersion: 2, config: original.versions[0].config });
  assert.equal(oldConfig.summary.before.falseNegative, 0);
  assert.equal(oldConfig.summary.after.falseNegative, 2);
  assert.equal(oldConfig.summary.after.falsePositive, 2);
});

test('published config must match its replay and old versions remain immutable', () => {
  const original = newWorkspace();
  const draft = candidate(original);
  const preview = compareDraft(original, draft);
  const moreData = runNext(original);
  const publication = { ...draft, reason: '补充定义', sampleIds: preview.sampleIds, fingerprint: preview.fingerprint };
  const published = publishDraft(moreData, publication);
  assert.equal(published.versions[1].replay.rows.length, 8);
  assert.equal(published.cache.length, 13);
  draft.config.rules[0].include.push('改过的草稿');
  assert.throws(() => publishDraft(moreData, publication), /请重新运行回放/);
  assert.deepEqual(published.versions[0].config, original.versions[0].config);
  assert.equal(published.versions[0].config.rules[0].include.includes('回声'), false);
});

test('mock expected labels never affect extraction and mapping-only changes are visible in replay', () => {
  const state = newWorkspace();
  const event = state.cache[0];
  const config = structuredClone(state.versions[0].config);
  const result = extract(event, config.rules);
  assert.deepEqual(extract({ ...event, expected: ['crash'] }, config.rules), result);
  config.mappings.find(({ recipientId }) => recipientId === 'quality').platform = '全部';
  const preview = compareDraft(state, { baseVersion: 1, config });
  assert.equal(preview.summary.changed, 1);
  assert.deepEqual(preview.summary.before, preview.summary.after);
  assert.equal(preview.rows.find(({ eventId }) => eventId === 'VOC-1021').after.personal[0].recipientId, 'quality');
});

test('weekly reports use the local Monday boundary', () => {
  assert.equal(weekStart('2026-11-01T15:59:59.999Z'), '2026-10-26');
  assert.equal(weekStart('2026-11-01T16:00:00.000Z'), '2026-11-02');
});
