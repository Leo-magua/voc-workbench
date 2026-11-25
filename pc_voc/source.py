import json
import os
import sqlite3
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from urllib.request import Request, urlopen

SLOT = 900
DEMO_START = int(datetime(2026, 11, 2, 1, tzinfo=timezone.utc).timestamp())
DEMO_END = DEMO_START + 6 * SLOT
DEMO_COUNTS = (3012, 2864, 3220, 0, 1480, 3106)
UNRELATED = (
    ('功能建议', '希望支持批量删除自定义快捷入口。'),
    ('账号咨询', '怎么修改登录页面显示的用户名？'),
    ('界面体验', '建议在深色模式里加大分割线的对比度。'),
    ('帮助文档', '请问个人资料页的说明在哪里查看？'),
    ('权限咨询', '想知道文档查看权限支持哪些设置。'),
)

CASES = {
    0: ('会议发言有明显回声', ['会议音频'], '多人会议里我一直听到自己的回声，换耳机后还是一样。'),
    1: ('升级后应用已经恢复', ['崩溃闪退'], '以前会闪退，今天升级后没有再闪退，现在可以正常工作了。'),
    2: ('跨设备打开仍是旧标题', ['文档编辑'], '桌面端改了标题，手机打开还是旧版本，等了很久都不同步。'),
    3: ('大文件列表一直转圈', ['性能卡顿'], '打开大文件列表后一直转圈，过了一分钟才出现。'),
    4: ('通话时突然听不到声音', [], '对方在讲话，我没声音，重新加入会议仍然听不见。'),
    5: ('注册功能咨询', ['同步失败'], '请问企业工作台能用个人邮箱注册吗？'),
    6: ('打开附件时应用闪退', ['崩溃闪退'], '打开第一个附件就闪退，每次重开都一样。'),
}


def utc(timestamp):
    return datetime.fromtimestamp(timestamp, timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z')


def parse_time(value):
    if not isinstance(value, str):
        raise ValueError('时间需为带时区的 ISO 8601 字符串。')
    parsed = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if parsed.tzinfo is None:
        raise ValueError('时间需带时区。')
    return int(parsed.timestamp())


def json_text(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False)


def mock_page(start, cursor):
    slot = (start - DEMO_START) // SLOT
    count = DEMO_COUNTS[slot]
    offset = int(cursor or 0)
    items = []
    for i in range(offset, min(offset + 700, count)):
        if i < len(CASES) or i % 47 < len(CASES):
            title, tags, body = CASES[i % 47]
        else:
            tag, body = UNRELATED[i % len(UNRELATED)]
            title, tags = tag, [tag]
        items.append({
            'id': f'VOC-{slot + 1:02}-{i + 1:05}',
            'created_at': utc(start + i * SLOT // max(count, 1)),
            'channel': ('客服工单', '应用反馈', '社区帖子')[i % 3],
            'title': title,
            'body': body,
            'tags': [{'name': tag, 'origin': 'voc_source'} for tag in tags],
            'metadata': {'platform': ('桌面端', '移动端', '网页端')[i % 3], 'locale': 'zh-CN'},
        })
    nxt = offset + len(items)
    return {'items': items, 'next_cursor': str(nxt) if nxt < count else None, 'total': count}


def get_page(start, cursor, demo):
    if demo:
        return mock_page(start, cursor)
    if os.environ.get('PC_VOC_SOURCE') == 'db':
        return lake_page(start, cursor)
    endpoint = os.environ.get('PC_VOC_SOURCE_URL')
    if not endpoint:
        raise ValueError('请配置 PC_VOC_SOURCE_URL，或让现有采集脚本调用 ingest。')
    url = urlsplit(endpoint)
    query = dict(parse_qsl(url.query))
    query.update(start=utc(start), end=utc(start + SLOT))
    query.pop('cursor', None)
    if cursor:
        query['cursor'] = cursor
    request = Request(urlunsplit(url._replace(query=urlencode(query))), headers={'Accept': 'application/json'})
    key = os.environ.get('PC_VOC_SOURCE_TOKEN')
    if key:
        request.add_header('Authorization', f'Bearer {key}')
    with urlopen(request, timeout=45) as response:
        return json.load(response)


def source_item(item, start):
    event_id = item['id']
    title, body, channel = item['title'], item['body'], item['channel']
    if not all(isinstance(value, str) for value in (event_id, title, body, channel)) or not event_id:
        raise ValueError('来源记录的 id、title、body、channel 应为字符串。')
    raw_tags = item['tags']
    if not isinstance(raw_tags, list):
        raise ValueError('tags 需为列表。')
    tags = [tag['name'] if isinstance(tag, dict) else tag for tag in raw_tags]
    if any(not isinstance(tag, str) for tag in tags):
        raise ValueError('来源标签应为字符串或带 name 的对象。')
    timestamp = parse_time(item['created_at'])
    if not start <= timestamp < start + SLOT:
        raise ValueError(f'来源记录 {event_id} 不在请求的 15 分钟窗口内。')
    return event_id, title, body, channel, json_text(tags), json_text(item)


# ---------- 本地按月分库 SQLite 数据源（PC_VOC_SOURCE=db） ----------
# 读 VOC 全量共享 lake（raw_YYYYMM.db，由 collect.py 唯一写入），作为工作台的来源，
# 不重复打 VOC API。一个 15 分钟窗口整窗作为一页返回，next_cursor 恒为 None。

LAKE_DIR = os.environ.get('PC_VOC_LAKE_DIR', '.demo/lake')
LAKE_TZ = timezone(timedelta(hours=8))   # VOC 数据 postsDate 为东八区本地时间


def _lake_local(start, offset_seconds):
    """UTC 窗口起点 → VOC 本地时间(+08:00) 'YYYY-MM-DD HH:MM:SS'。"""
    return datetime.fromtimestamp(start + offset_seconds, LAKE_TZ).strftime('%Y-%m-%d %H:%M:%S')


def _as_list(value):
    try:
        parsed = json.loads(value) if isinstance(value, str) else value
    except Exception:
        return []
    return parsed if isinstance(parsed, list) else []


def _view_tags(view):
    """view 四级观点分类 → 去重分类名列表（第一层预筛的标签来源之一）。"""
    names, seen = [], set()
    for node in _as_list(view):
        if not isinstance(node, dict):
            continue
        for key in ('firstCategory', 'secondCategory', 'thirdCategory', 'fourthCategory',
                    'viewpointCategory', 'viewpointName'):
            value = node.get(key)
            if isinstance(value, str) and value.strip() and value not in seen:
                seen.add(value)
                names.append(value)
    return names


def _scenario_tags(scenarioTags):
    names = []
    for tag in _as_list(scenarioTags):
        if isinstance(tag, dict) and tag.get('scenarioTagsName'):
            names.append(str(tag['scenarioTagsName']))
        elif isinstance(tag, str) and tag:
            names.append(tag)
    return names


def lake_page(start, cursor):
    """从按月分库 SQLite 读一个 15 分钟窗口，返回来源契约 {items, next_cursor, total}。"""
    local_start = _lake_local(start, 0)
    local_end = _lake_local(start, SLOT)
    items = []
    months = {local_start[:7].replace('-', ''), local_end[:7].replace('-', '')}
    for ym in sorted(months):
        path = os.path.join(LAKE_DIR, f'raw_{ym}.db')
        if not os.path.exists(path):
            continue
        conn = sqlite3.connect(path)
        rows = conn.execute(
            "SELECT id,postsDate,text,postsTitle,source_CATEGORY,source_SECOND,source_THIRD,"
            "url,productName,subFamily,sentiment,problemFlag,voice_CLASSIFY,view,"
            "scenarioTags,scenarioContent,topic FROM records "
            "WHERE postsDate >= ? AND postsDate < ? ORDER BY postsDate",
            (local_start, local_end)).fetchall()
        conn.close()
        for row in rows:
            (rid, postsDate, text, title, src_cat, src_second, src_third, url,
             product, subfam, sent, pflag, vc, view, stag, scontent, topic) = row
            tags, seen = [], set()
            for name in _view_tags(view) + _scenario_tags(stag):
                if name not in seen:
                    seen.add(name)
                    tags.append(name)
            items.append({
                'id': str(rid),
                'created_at': (postsDate or '').replace(' ', 'T') + '+08:00',
                'channel': src_third or src_second or src_cat or '未知渠道',
                'title': title or '',
                'body': text or '',
                'tags': tags,
                'metadata': {
                    'platform': src_second or src_cat or '',
                    'productName': product or '',
                    'subFamily': subfam or '',
                    'sentiment': sent if sent is not None else 0,
                    'problemFlag': pflag if pflag is not None else 0,
                    'voice_CLASSIFY': vc if vc is not None else 0,
                    'url': url or '',
                    'scenarioContent': scontent or '',
                    'topic': topic if topic is not None else 0,
                },
            })
    return {'items': items, 'next_cursor': None, 'total': len(items)}
