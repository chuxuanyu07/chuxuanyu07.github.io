"""Build the private daily reading list. No credentials or notebook access."""
from email.utils import parsedate_to_datetime
from urllib.request import Request, urlopen
from xml.etree import ElementTree as ET
import html, re, time

FEED = 'https://rss.arxiv.org/rss/cs.RO'
LIMIT = 3
TOPICS = [
    ('VLA', 8, r'\bvlas?\b|vision[ -]language[ -]action|[a-z]+vla\b'),
    ('世界模型', 8, r'world[ -](?:action[ -])?models?|\bwams?\b|video (?:foundation |generative )?model'),
    ('策略学习', 6, r'robot(?:ic)? polic|action chunks?|action (?:generation|expert|decoder)|latent actions?|diffusion polic|flow[ -]matching'),
    ('强化学习', 5, r'reinforcement learning|\b(?:grpo|rl|rft)\b|policy optimi[sz]ation'),
    ('机器人操作', 4, r'robot(?:ic)? manipulation|dexterous manipulation|bimanual|long.horizon manipulation|manipulation polic'),
    ('具身智能', 4, r'embodied (?:ai|agent|world|reasoning)|vision[ -]language models?|\bvlms?\b'),
]
PATTERNS=[(tag,w,re.compile(pat,re.I)) for tag,w,pat in TOPICS]

def clean(text):
    return ' '.join(html.unescape(re.sub('<[^>]{1,100}>',' ',text)).split())

def rank(title, abstract):
    tags,score=[],0
    for tag,w,pattern in PATTERNS:
        if pattern.search(title):
            score+=w*2
        elif pattern.search(abstract):
            score+=w
        else:
            continue
        tags.append(tag)
    if not any(t in tags for t in ('VLA','世界模型','机器人操作','策略学习')): return [],0
    if re.search('driving|autonomous vehicle|malicious|attack|adversarial|surveillance',title,re.I):score-=15
    if re.search('RoboTwin|LIBERO|RoboCasa|post.training|action chunks?|action expert',abstract,re.I):score+=4
    return tags,score

def highlight(abstract):
    sentences=re.split(r'(?<=[.!?])\s+(?=[A-Z])',abstract)
    methods=[s for s in sentences if re.search(r'\b(?:we|this (?:paper|work)) (?:here |therefore |first )?(?:introduce|present|propose|study|develop|investigate|design|explore|show|analyze|find|demonstrate)',s,re.I)]
    return (methods or sentences)[0]

def collect(raw):
    channel=ET.fromstring(raw).find('channel')
    date=parsedate_to_datetime(channel.findtext('pubDate')).date().isoformat()
    candidates={}
    for item in channel.findall('item'):
        if item.findtext('{*}announce_type') not in ('new','cross','cross-list'):continue
        m=re.fullmatch(r'https?://arxiv.org/abs/(\d{4}\.\d{4,5})(?:v\d+)?',item.findtext('link',''))
        if not m: continue
        ident=m[1]
        title=clean(item.findtext('title','')).replace(r'{\sigma}','σ').replace(r'$\Sigma$','Σ')
        abstract=clean(item.findtext('description','').partition('Abstract:')[2])
        if not (title and abstract): continue
        tags,score=rank(title,abstract)
        if score<10:continue
        authors=clean(item.findtext('{*}creator',''))
        candidates[ident]=(score,dict(id=ident,title=title,authors=authors,tags=tags,excerpt=highlight(abstract)))
    return date,[p for _,p in sorted(candidates.values(),key=lambda x:(-x[0],x[1]['id']))]

def download():
    for i in range(3):
        try:
            req=Request(FEED,headers={'User-Agent':'XuanyuPaperDigest/1.0 (+https://chuxuanyu07.github.io/paper/)'})
            with urlopen(req,timeout=40) as r: return r.read(16000000)
        except OSError:
            if i==2:raise
            time.sleep(8*(i+1))
