// 5 个安装包的元数据（构建/打包/测试/发布共用）。
// 客户可见的公开信息在这里统一维护；改版本号、描述或 scope 提示时只改这里。

export const VERSION = '0.2.0'
export const REPO_URL = 'https://github.com/xfjsssq/dsh-qai-plugins'
export const SITE_URL = 'https://api.helloltq.dpdns.org:3002'
export const SECURITY_URL = SITE_URL + '/security'

export const PACKAGES = [
  {
    name: 'dsh-qai-checkin',
    dir: 'dsh-qai-checkin',
    version: VERSION,
    features: ['checkin'],
    tokenRequired: true,
    tokenRef: 'QAI_CHECKIN_ACCESS_TOKEN',
    apiPrefix: '/dsh-qai-checkin/api',
    sectionId: 'qai-checkin',
    label: 'Q AI 签到',
    order: 61,
    title: 'Q AI 签到',
    subtitle: '查看今天是否已签到、今日奖励与当前额度；只在您主动点击或对助手说「签到」时执行，不会自动签到。',
    scopes: ['checkin:read', 'checkin:write', 'profile:read'],
    featureLabels: { checkin: '签到' },
    description: 'Q AI 签到（DSH 插件）：查看今日签到状态、今日奖励与当前额度；只在客户主动触发时签到，绝无自动/定时签到。',
    tgz: 'dsh-qai-checkin-' + VERSION + '.tgz',
  },
  {
    name: 'dsh-qai-announcements',
    dir: 'dsh-qai-announcements',
    version: VERSION,
    features: ['announcements'],
    tokenRequired: false,
    tokenRef: null,
    apiPrefix: '/dsh-qai-announcements/api',
    sectionId: 'qai-announcements',
    label: 'Q AI 公告',
    order: 62,
    title: 'Q AI 公告',
    subtitle: '只读查看 Q AI 站点公开公告；不需要令牌，不会读取或修改你的个人已读状态。',
    scopes: [],
    featureLabels: { announcements: '公告' },
    description: 'Q AI 公告（DSH 插件）：只读查看 Q AI 站点公开公告，不需要令牌，不触碰个人已读状态。',
    tgz: 'dsh-qai-announcements-' + VERSION + '.tgz',
  },
  {
    name: 'dsh-qai-keys',
    dir: 'dsh-qai-keys',
    version: VERSION,
    features: ['keys'],
    tokenRequired: true,
    tokenRef: 'QAI_KEYS_ACCESS_TOKEN',
    apiPrefix: '/dsh-qai-keys/api',
    sectionId: 'qai-keys',
    label: 'Q AI 密钥',
    order: 63,
    title: 'Q AI 密钥',
    subtitle: '查看、新建、删除你自己的 Q AI API 密钥（sk- 开头）；列表只显示脱敏密钥，新建时最多展示一次完整密钥。',
    scopes: ['api_key:read', 'api_key:write'],
    featureLabels: { keys: '密钥' },
    description: 'Q AI 密钥（DSH 插件）：列出、新建、删除自己的 API 密钥；默认只显示脱敏密钥，不申请查看完整密钥的权限。',
    tgz: 'dsh-qai-keys-' + VERSION + '.tgz',
  },
  {
    name: 'dsh-qai-subscription',
    dir: 'dsh-qai-subscription',
    version: VERSION,
    features: ['subscription'],
    tokenRequired: true,
    tokenRef: 'QAI_SUBSCRIPTION_ACCESS_TOKEN',
    apiPrefix: '/dsh-qai-subscription/api',
    sectionId: 'qai-subscription',
    label: 'Q AI 订阅',
    order: 64,
    title: 'Q AI 订阅',
    subtitle: '查看当前订阅、周额度与 5 小时窗口、重置卡；可手动切换两个限额开关（不做购买/换卡/支付）。',
    scopes: ['subscription:read', 'subscription:write'],
    featureLabels: { subscription: '订阅' },
    description: 'Q AI 订阅（DSH 插件）：查看当前订阅、周额度与 5 小时窗口、重置卡与限额开关（不购买/不支付）。',
    tgz: 'dsh-qai-subscription-' + VERSION + '.tgz',
  },
  {
    name: 'dsh-qai-all',
    dir: 'dsh-qai-all',
    version: VERSION,
    features: ['checkin', 'announcements', 'keys', 'subscription'],
    tokenRequired: true,
    tokenRef: 'QAI_ASSISTANT_ACCESS_TOKEN',
    apiPrefix: '/dsh-qai-all/api',
    sectionId: 'qai',
    label: 'Q AI 小助手',
    order: 60,
    title: 'Q AI 小助手',
    subtitle: '签到、站点公告、API 密钥与订阅管理四合一；签到只在您主动点击或明确对助手说「签到」时执行，不会自动签到。',
    scopes: ['checkin:read', 'checkin:write', 'profile:read', 'api_key:read', 'api_key:write', 'subscription:read', 'subscription:write'],
    featureLabels: { checkin: '签到', announcements: '公告', keys: '密钥', subscription: '订阅' },
    description: 'Q AI 小助手（DSH 插件合集）：签到、公开公告、API 密钥与订阅管理四合一。',
    tgz: 'dsh-qai-all-' + VERSION + '.tgz',
  },
]

export function byName(name) {
  const hit = PACKAGES.find((pkg) => pkg.name === name)
  if (!hit) throw new Error('unknown package: ' + name)
  return hit
}
