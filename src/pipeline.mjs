const normalize = (text) => text.normalize('NFKC').toLowerCase();

export function extract(event, rules) {
  const text = normalize(event.summary + '\n' + event.text);
  const checks = rules.map((rule) => {
    const include = rule.include.filter((word) => text.includes(normalize(word)));
    const exclude = rule.exclude.filter((word) => text.includes(normalize(word)));
    return {
      ruleId: rule.id,
      label: rule.label,
      include,
      exclude,
      hit: include.length > 0 && exclude.length === 0,
    };
  });
  return { eventId: event.id, checks, ruleIds: checks.filter((check) => check.hit).map((check) => check.ruleId) };
}

export function mapResult(event, result, mappings) {
  return mappings.flatMap(({ recipientId, ruleIds, platform }) => {
    if (platform !== '全部' && platform !== event.platform) return [];
    return result.ruleIds
      .filter((ruleId) => ruleIds.includes(ruleId))
      .map((ruleId) => ({ recipientId, ruleId, eventId: event.id }));
  });
}

function computeSample(event, config) {
  const result = extract(event, config.rules);
  const actual = result.ruleIds;
  return {
    actual,
    checks: result.checks,
    personal: mapResult(event, result, config.mappings),
    falsePositive: actual.filter((id) => !event.expected.includes(id)),
    falseNegative: event.expected.filter((id) => !actual.includes(id)),
    truePositive: actual.filter((id) => event.expected.includes(id)),
  };
}

export function evaluate(events, baseline, candidate) {
  const empty = () => ({ truePositive: 0, falsePositive: 0, falseNegative: 0 });
  const summary = { before: empty(), after: empty(), changed: 0 };
  const rows = events.map((event) => {
    const before = computeSample(event, baseline);
    const after = computeSample(event, candidate);
    for (const metric of Object.keys(summary.before)) {
      summary.before[metric] += before[metric].length;
      summary.after[metric] += after[metric].length;
    }
    const changed = JSON.stringify(before.actual) !== JSON.stringify(after.actual)
      || JSON.stringify(before.personal) !== JSON.stringify(after.personal);
    if (changed) summary.changed += 1;
    return { eventId: event.id, expected: event.expected, before, after, changed };
  });
  return { sampleIds: events.map(({ id }) => id), summary, rows };
}

export function weekStart(iso) {
  // ISO weeks in the demo use UTC+8, including Monday 00:00 local.
  const local = new Date(Date.parse(iso) + 8 * 60 * 60 * 1000);
  local.setUTCHours(0, 0, 0, 0);
  local.setUTCDate(local.getUTCDate() - (local.getUTCDay() + 6) % 7);
  return local.toISOString().slice(0, 10);
}

export function weeklyReports(outbox) {
  const groups = new Map();
  for (const message of outbox) {
    const week = weekStart(message.time);
    const key = week + '/' + message.recipientId;
    if (!groups.has(key)) groups.set(key, { week, recipientId: message.recipientId, messages: [] });
    groups.get(key).messages.push(message);
  }
  return [...groups.values()].map((report) => ({
    ...report,
    caseCount: new Set(report.messages.map(({ eventId }) => eventId)).size,
    categories: Object.entries(report.messages.reduce((counts, { ruleId }) => {
      counts[ruleId] = (counts[ruleId] ?? 0) + 1;
      return counts;
    }, {})).map(([ruleId, count]) => ({ ruleId, count })),
  }));
}
