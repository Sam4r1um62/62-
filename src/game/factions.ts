import type { NationId, PartFaction, TeamId } from './types';

export interface NationMeta {
  id: NationId;
  name: string;
  shortName: string;
  seriesName: string;
  accent: string;
  bgTint: string;
  allies: PartFaction[];
  bloc: string;
  doctrine: string;
  lore: string;
  escortLabel: string; // e.g. 轻护 or 中护 (for ru)
}

export const WORLD_LORE = {
  era: '2147 年 · 碎带公约纪元',
  title: '铝皮时代：轨道冷战与七国武装',
  summary:
    '氦-3 与稀土小行星带点燃了新一轮太空军备竞赛。为了在低成本轨道运输中塞入最大火力，各国工程师抛弃幻想，回到“薄铝罐头+反应堆+散热翅片+导弹巢”的硬核路线。2144 年《近地防扩散备忘录》破裂后，欧亚深空共同体与北大西洋轨道同盟围绕月背与拉格朗日矿区展开高强度电子斗蛐蛐演训与多方代理人混战。',
  blocs: [
    {
      name: '欧亚深空共同体 (EDSC)',
      members: '中国 · 俄罗斯',
      color: '#f97316',
      desc: '重工业与体系火力同盟，共享“解放”与“勇士”两大技术货架，强调抗战损、远程重弹与低成本规模优势。',
    },
    {
      name: '北大西洋轨道同盟 (NOAC)',
      members: '美国 · 英国 · 德国 · 法国 · 日本',
      color: '#38bdf8',
      desc: '多边精密防务网络，内部依双边条约互通隐身、能源、轨道炮、精密光束与抗干扰技术。',
    },
    {
      name: '公约中立 / 自由市场',
      members: '国际 · 自由',
      color: '#94a3b8',
      desc: '国际维和观察队仅获准采购无归属通用件；自由雇佣兵船坞则无视条约，可将全球尖端积木混装一船。',
    },
  ],
};

export const NATIONS: Record<NationId, NationMeta> = {
  cn: {
    id: 'cn',
    name: '中国',
    shortName: '中',
    seriesName: '解放',
    accent: '#ef4444',
    bgTint: 'rgba(239, 68, 68, 0.14)',
    allies: ['ru'],
    bloc: '欧亚深空共同体',
    doctrine: '体系协同 · 均衡高能 · 远射数据链',
    lore: '“解放”系列坚持模块化工业化路线，以高性价比复合甲、稳定可靠的电磁轨、远距数据链主动弹及均衡核推著称，与俄罗斯共享重工业补给链。',
    escortLabel: '轻护',
  },
  ru: {
    id: 'ru',
    name: '俄罗斯',
    shortName: '俄',
    seriesName: '勇士',
    accent: '#f97316',
    bgTint: 'rgba(249, 115, 22, 0.14)',
    allies: ['cn'],
    bloc: '欧亚深空共同体',
    doctrine: '重甲暴虐 · 大口径 · 反辐射饱和',
    lore: '“勇士”系列信奉极致暴力美学与硬抗 survivabilty：超厚爆反装甲、大后坐力破甲重炮、高推重化学引擎与致命重型半主动/反辐射飞弹，连轻型护卫舰都被升级成重装中护。',
    escortLabel: '中护',
  },
  us: {
    id: 'us',
    name: '美国',
    shortName: '美',
    seriesName: '暗影',
    accent: '#818cf8',
    bgTint: 'rgba(129, 140, 248, 0.14)',
    allies: ['uk', 'jp', 'de'],
    bloc: '北大西洋轨道同盟',
    doctrine: '极低RCS隐身 · 主动电子对抗 · 多模猎杀',
    lore: '“暗影”系列斥巨资押注超材料吸波蒙皮、低温相变舱、拖曳诱饵与多模主动弹，致力于先敌发现、先敌发射并让敌方雷达弹彻底失明。',
    escortLabel: '轻护',
  },
  uk: {
    id: 'uk',
    name: '英国',
    shortName: '英',
    seriesName: '能量',
    accent: '#22d3ee',
    bgTint: 'rgba(34, 211, 238, 0.14)',
    allies: ['us', 'fr', 'de', 'jp'],
    bloc: '北大西洋轨道同盟',
    doctrine: '顶尖能源 · 连续高能激光 · 巨型散热',
    lore: '“能量”系列将核聚变供电与高功率光束武器发挥到极致，配备高效巨型伸缩散热翼与强力电子压制吊舱，是同盟中最可靠的火力与电子枢纽。',
    escortLabel: '轻护',
  },
  de: {
    id: 'de',
    name: '德国',
    shortName: '德',
    seriesName: '台风',
    accent: '#fbbf24',
    bgTint: 'rgba(251, 191, 36, 0.14)',
    allies: ['us', 'uk', 'fr'],
    bloc: '北大西洋轨道同盟',
    doctrine: '精密高速动能 · 高跳弹斜甲 · 极速姿控',
    lore: '“台风”系列传承精密重工基因，以高初速连发磁轨、大倾角跳弹复合甲、高响应飞轮与高机动截击弹称霸中近距格斗。',
    escortLabel: '轻护',
  },
  fr: {
    id: 'fr',
    name: '法国',
    shortName: '法',
    seriesName: '优雅',
    accent: '#c084fc',
    bgTint: 'rgba(192, 132, 252, 0.14)',
    allies: ['uk', 'de'],
    bloc: '北大西洋轨道同盟',
    doctrine: '轻量远射 · 精密光束 · 敏捷优雅',
    lore: '“优雅”系列追求极致推重比与射程美学：超轻复合材料框架、远距精密固体激光、低耗高比冲推进及兼具诱骗美感的高速拖曳诱饵。',
    escortLabel: '轻护',
  },
  jp: {
    id: 'jp',
    name: '日本',
    shortName: '日',
    seriesName: '三菱',
    accent: '#34d399',
    bgTint: 'rgba(52, 211, 153, 0.14)',
    allies: ['us', 'uk'],
    bloc: '北大西洋轨道同盟',
    doctrine: '高敏传感 · 焦平面抗干扰 · 微型电推',
    lore: '“三菱”系列专注极致微型化与光电精度：超高灵敏度被动红外、焦平面抗干扰成像导弹、超高效霍尔电推与急速响应近防激光。',
    escortLabel: '轻护',
  },
  intl: {
    id: 'intl',
    name: '国际',
    shortName: '国',
    seriesName: '公约通用',
    accent: '#94a3b8',
    bgTint: 'rgba(148, 163, 184, 0.14)',
    allies: [],
    bloc: '公约中立',
    doctrine: '通用标准 · 低价合规 · 易于维修',
    lore: '国际轨道维和署严格受限于《碎带公约》，只能使用无国家归属的标准商用模块化部件，以可靠与低成本维持秩序。',
    escortLabel: '轻护',
  },
  free: {
    id: 'free',
    name: '自由',
    shortName: '由',
    seriesName: '无限制混装',
    accent: '#e2e8f0',
    bgTint: 'rgba(226, 232, 240, 0.12)',
    allies: ['cn', 'ru', 'us', 'uk', 'de', 'fr', 'jp'],
    bloc: '自由船坞',
    doctrine: '不受盟约限制 · 全球尖端混搭',
    lore: '游离于公约之外的黑市试验场与雇佣兵船坞，只要预算管够，你可以把勇士重甲、暗影吸波甲、能量巨激光与三菱焦平面弹全部拼在同一艘怪兽上。',
    escortLabel: '轻护',
  },
};

export const NATION_LIST: NationMeta[] = [
  NATIONS.cn,
  NATIONS.ru,
  NATIONS.us,
  NATIONS.uk,
  NATIONS.de,
  NATIONS.fr,
  NATIONS.jp,
  NATIONS.intl,
  NATIONS.free,
];

export const PLAYABLE_FACTIONS: Exclude<NationId, 'intl' | 'free'>[] = [
  'cn',
  'ru',
  'us',
  'uk',
  'de',
  'fr',
  'jp',
];

export const PART_FACTION_META: Record<
  PartFaction,
  { label: string; short: string; series: string; color: string }
> = {
  neutral: { label: '无归属通用', short: '通用', series: '通用', color: '#94a3b8' },
  cn: { label: '中国·解放', short: '中', series: '解放', color: '#ef4444' },
  ru: { label: '俄系·勇士', short: '俄', series: '勇士', color: '#f97316' },
  us: { label: '美系·暗影', short: '美', series: '暗影', color: '#818cf8' },
  uk: { label: '英系·能量', short: '英', series: '能量', color: '#22d3ee' },
  de: { label: '德系·台风', short: '德', series: '台风', color: '#fbbf24' },
  fr: { label: '法系·优雅', short: '法', series: '优雅', color: '#c084fc' },
  jp: { label: '日系·三菱', short: '日', series: '三菱', color: '#34d399' },
};

export function canNationUsePart(nation: NationId, partFaction: PartFaction = 'neutral'): boolean {
  if (partFaction === 'neutral') return true;
  if (nation === 'free') return true;
  if (nation === 'intl') return false;
  if (nation === partFaction) return true;
  return NATIONS[nation].allies.includes(partFaction);
}

export function getPartRelation(
  nation: NationId,
  partFaction: PartFaction = 'neutral',
): 'neutral' | 'own' | 'ally' | 'locked' {
  if (partFaction === 'neutral') return 'neutral';
  if (nation === 'free') return 'own';
  if (nation === 'intl') return 'locked';
  if (nation === partFaction) return 'own';
  if (NATIONS[nation].allies.includes(partFaction)) return 'ally';
  return 'locked';
}

export const TEAM_ORDER: TeamId[] = ['alpha', 'bravo', 'charlie', 'delta'];

export const TEAM_META: Record<
  TeamId,
  { id: TeamId; label: string; short: string; color: string; textClass: string; borderClass: string; bgSoft: string }
> = {
  alpha: {
    id: 'alpha',
    label: '蓝方',
    short: '蓝',
    color: '#38bdf8',
    textClass: 'text-sky-300',
    borderClass: 'border-sky-400/60',
    bgSoft: 'bg-sky-500/15',
  },
  bravo: {
    id: 'bravo',
    label: '琥珀方',
    short: '红',
    color: '#f59e0b',
    textClass: 'text-amber-300',
    borderClass: 'border-amber-400/60',
    bgSoft: 'bg-amber-500/15',
  },
  charlie: {
    id: 'charlie',
    label: '翡翠方',
    short: '绿',
    color: '#34d399',
    textClass: 'text-emerald-300',
    borderClass: 'border-emerald-400/60',
    bgSoft: 'bg-emerald-500/15',
  },
  delta: {
    id: 'delta',
    label: '绯红方',
    short: '紫',
    color: '#f472b6',
    textClass: 'text-pink-300',
    borderClass: 'border-pink-400/60',
    bgSoft: 'bg-pink-500/15',
  },
};

export interface BudgetTemplate {
  id: string;
  label: string;
  limit: number; // 0 = unlimited
  desc: string;
}

export const SHIP_BUDGET_TEMPLATES: BudgetTemplate[] = [
  { id: 'unlimited', label: '无限预算', limit: 0, desc: '自由实验无上限' },
  { id: 'light', label: '轻护 900', limit: 900, desc: '低成本巡逻铝罐' },
  { id: 'medium', label: '驱逐 1,600', limit: 1600, desc: '主力护卫/中护级' },
  { id: 'heavy', label: '重护 2,600', limit: 2600, desc: '重装突破编队舰' },
  { id: 'mothership', label: '母舰 5,500', limit: 5500, desc: '大型体系旗舰' },
];

export const FLEET_BUDGET_TEMPLATES: BudgetTemplate[] = [
  { id: 'unlimited', label: '无限预算', limit: 0, desc: '不限造价自由混战' },
  { id: 'skirmish', label: '小规模 2,000', limit: 2000, desc: '轻装快艇遭遇战' },
  { id: 'escort', label: '护航编队 4,500', limit: 4500, desc: '标准分队战术对抗' },
  { id: 'fleet', label: '主力会战 9,000', limit: 9000, desc: '重护+电子战体系战' },
  { id: 'titan', label: '母舰决战 18,000', limit: 18000, desc: '母舰护航超级大会战' },
];

export const ECCM_META: Record<
  'narrow_fov' | 'gate_off' | 'sidelobe' | 'doppler_filter' | 'fpa',
  { label: string; short: string; cost: number; desc: string }
> = {
  narrow_fov: {
    label: '缩圈抗干扰',
    short: '缩圈',
    cost: 12,
    desc: '收窄导引头视场门限，大幅降低侧向诱饵/箔条诱骗范围',
  },
  gate_off: {
    label: '闭眼抗干扰',
    short: '闭眼',
    cost: 16,
    desc: '检测到强干扰脉冲时短暂闭锁转惯导盲飞，越过诱饵后重捕目标',
  },
  sidelobe: {
    label: '追击旁瓣(雷达)',
    short: '追旁瓣',
    cost: 18,
    desc: '雷达弹遭遇强干扰时反锁敌方干扰机旁瓣辐射源保持追击',
  },
  doppler_filter: {
    label: '多普勒滤波(雷达)',
    short: '滤波',
    cost: 20,
    desc: '速度门与频率捷变，过滤低速箔条云并削弱噪声压制',
  },
  fpa: {
    label: '焦平面成像(红外)',
    short: '焦平面',
    cost: 24,
    desc: '识别热源轮廓与温差分布，极难被常规热诱弹欺骗',
  },
};

export const SEEKER_META: Record<
  'ir' | 'arh' | 'sarh',
  { label: string; short: string; color: string; extraCost: number }
> = {
  ir: { label: '红外 IR', short: '红外', color: '#ef4444', extraCost: 14 },
  arh: { label: '主动 ARH', short: '主动', color: '#38bdf8', extraCost: 22 },
  sarh: { label: '半主动 SARH', short: '半主动', color: '#06b6d4', extraCost: 16 },
};

export const GUIDANCE_ADDON_META: Record<
  'ins' | 'datalink' | 'hoj',
  { label: string; cost: number; desc: string }
> = {
  ins: { label: '惯导', cost: 8, desc: '失锁或中段按目标预测航迹推算' },
  datalink: { label: '数据链', cost: 14, desc: '共享友舰航迹与半主动雷达照射' },
  hoj: { label: '反辐射', cost: 18, desc: '锁定强电磁/干扰源，无视箔条压制' },
};

export function formatCost(cost: number): string {
  const n = Math.round(cost);
  return `${n.toLocaleString('zh-CN')} Cr`;
}
