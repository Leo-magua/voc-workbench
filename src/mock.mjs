export const clockStart = '2026-11-02T01:00:00.000Z';
export const tickMs = 15 * 60 * 1000;

export const recipients = [
  { id: 'quality', name: '林遥', team: '桌面端质量', need: '跟踪桌面端崩溃和卡顿' },
  { id: 'audio', name: '周宁', team: '会议体验', need: '跟踪会议声音异常和音频体验' },
  { id: 'sync', name: '陈澄', team: '云盘体验', need: '跟踪用户的同步失败问题' },
];

export const initialConfig = {
  rules: [
    { id: 'audio', label: '音频异常', include: ['没声音', '杂音', '断断续续'], exclude: [] },
    { id: 'crash', label: '崩溃闪退', include: ['闪退', '崩溃'], exclude: [] },
    { id: 'slow', label: '性能卡顿', include: ['卡顿', '转圈', '卡死'], exclude: [] },
    { id: 'sync', label: '同步失败', include: ['同步失败', '不同步', '上传失败'], exclude: [] },
  ],
  mappings: [
    { recipientId: 'quality', ruleIds: ['crash', 'slow'], platform: '桌面端' },
    { recipientId: 'audio', ruleIds: ['audio'], platform: '全部' },
    { recipientId: 'sync', ruleIds: ['sync'], platform: '全部' },
  ],
};

const row = (id, source, platform, summary, text, expected = []) =>
  ({ id: 'VOC-' + id, source, platform, summary, text, expected });

const batches = [
  [
    row(1018, '客服工单', '桌面端', '会议发言有明显回声', '开飞书会议时，我刚说完就能听见自己的回声，其他参会者也反馈听见了。换了两个耳机都一样。', ['audio']),
    row(1019, '应用反馈', '桌面端', '打开大文件时闪退', '更新后打开上周的项目文件就闪退，重新安装也能复现。', ['crash']),
    row(1020, '客服工单', '桌面端', '升级后已恢复正常', '之前开应用就闪退，装了今天的版本后没有再闪退，现在可以正常用了。'),
    row(1021, '社区帖子', '网页端', '切换页面持续转圈', '打开文档列表后一直转圈，等了一分钟才出现内容。', ['slow']),
    row(1022, '应用反馈', '桌面端', '文件同步到一半失败', '文件夹里有 18 个文件，其中 4 个提示同步失败，重试还是不行。', ['sync']),
    row(1023, '客服工单', '移动端', '会议音频断断续续', '加入会议后对方声音断断续续，切换 Wi-Fi 后仍会出现。', ['audio']),
    row(1024, '社区帖子', '移动端', '希望添加深色模式', '晚上阅读文档时希望支持跟随系统切换深色。'),
    row(1025, '应用反馈', '桌面端', '共享时出现卡顿和杂音', '共享桌面后页面持续卡顿，麦克风有持续杂音。停止共享后两个问题都消失。', ['slow', 'audio']),
  ],
  [
    row(1026, '客服工单', '网页端', '远程会议听到回声', '今天加入会议后，对方一发言就有回声，换浏览器仍然存在。', ['audio']),
    row(1027, '社区帖子', '桌面端', '确认修复后的版本可以使用', '昨天升级后没再闪退，连续开了三次应用都正常。'),
    row(1028, '应用反馈', '桌面端', '开应用时闪退且同步失败', '一打开附件界面就闪退，重开后又看到一个同步失败的提示。', ['crash', 'sync']),
    row(1029, '客服工单', '移动端', '媒体播放没有声音', '我开了系统声音但点播放还是没声音，换网络也不管用。', ['audio']),
    row(1030, '应用反馈', '网页端', '分享链接体验反馈', '建议复制链接之后直接提示链接权限范围。'),
  ],
  [
    row(1031, '应用反馈', '桌面端', '会议接入设备后有回声', '插上外接扬声器后出现回声，重新加入会议依然能听见。', ['audio']),
    row(1032, '客服工单', '桌面端', '文档预览偶尔卡死', '打开两份大型 PDF 后，第一个预览窗口直接卡死。', ['slow']),
    row(1033, '社区帖子', '网页端', '同一份文档不同步', '网页改了标题，换个设备看还是旧标题，两边不同步。', ['sync']),
    row(1034, '客服工单', '移动端', '查询通知设置', '怎么设置只接收我参与的文档通知？'),
  ],
  [],
  [
    row(1035, '应用反馈', '移动端', '语音播放全程带杂音', '同一条语音放了三次都有杂音，其他 App 播放正常。', ['audio']),
    row(1036, '社区帖子', '桌面端', '希望有离线搜索', '希望没网的时候也能按文件名搜索之前打开过的内容。'),
    row(1037, '客服工单', '桌面端', '主页滚动时崩溃', '只要往下滚到历史项目就会崩溃，刷新两次都能复现。', ['crash']),
  ],
];

export const batchCount = batches.length;

export function fetchMock(cursor, time) {
  const rows = batches[cursor];
  const receivedAt = new Date(time).getTime();
  const fresh = rows.map((event, index) => ({
    ...event, receivedAt: new Date(receivedAt - (index + 1) * 60_000).toISOString(),
  }));
  // Simulate a source endpoint whose windows overlap.
  return cursor === 1 ? [batches[0][1], ...fresh] : fresh;
}
