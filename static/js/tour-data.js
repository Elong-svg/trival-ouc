export const CATEGORY_CONFIG = {
  history: {
    label: '历史建筑',
    icon: 'landmark',
    color: '#DC2626',
    bgColor: '#FEF2F2',
    markerClass: 'marker-history'
  },
  education: {
    label: '科普教育',
    icon: 'microscope',
    color: '#2563EB',
    bgColor: '#EFF6FF',
    markerClass: 'marker-education'
  },
  nature: {
    label: '自然景观',
    icon: 'leaf',
    color: '#16A34A',
    bgColor: '#F0FDF4',
    markerClass: 'marker-nature'
  },
  facility: {
    label: '校园设施',
    icon: 'graduation-cap',
    color: '#6B7280',
    bgColor: '#F9FAFB',
    markerClass: 'marker-facility'
  }
};

export const SPOTS = {
  gate: {
    id: 'gate',
    name: '中国海洋大学鱼山校区(南门)',
    coord: [120.3352, 36.0618],
    category: 'history',
    tags: ['历史', '校园'],
    title: '鱼山校区校门',
    photoAlt: '鱼山路校门石柱与门内的六二楼',
    photoPosition: '50% 58%',
    source: 'https://news.ouc.edu.cn/2024/1024/c91a117634/page.htm',
    shortDesc: '鱼山路 5 号的校门，两侧石柱与门内六二楼的中央塔楼彼此呼应，是观察鱼山校园布局的起点。',
    estimatedStay: 5,
    studyHighlights: '校门石柱、六二楼塔楼和校园入口构图',
    suitableGrades: ['primary_1_3', 'primary_4_6', 'middle_school', 'high_school'],
    relatedSubjects: ['历史', '地理'],
    aiPrompt: {
      primary: '用故事讲讲这扇大门的历史，为什么它长这个样子？',
      middle: '介绍鱼山路校门和校园沿革，联系中国近代教育发展',
      high: '分析校门与六二楼在空间构图上的关系'
    },
    tasks: [
      { type: 'observe', text: '找出校门石柱与远处的六二楼塔楼' },
      { type: 'think', text: '从校门看进去，石柱和塔楼怎样构成画面？' }
    ]
  },
  bismarck: {
    id: 'bismarck',
    name: '俾斯麦兵营旧址',
    coord: [120.3345, 36.0632],
    category: 'history',
    tags: ['历史', '建筑', '全国文保'],
    photoAlt: '俾斯麦兵营旧址一处营房的石砌外墙与拱窗',
    photoPosition: '50% 59%',
    source: 'pdfs/景点史料.pdf',
    shortDesc: '德占青岛时期留下的兵营建筑群，拱窗、花岗岩墙基和山墙饰纹至今可辨。旧址列入全国重点文物保护单位。',
    estimatedStay: 15,
    studyHighlights: '德式军营建筑、花岗岩工艺、从兵营到学府的功能蜕变',
    suitableGrades: ['middle_school', 'high_school'],
    relatedSubjects: ['历史', '地理'],
    aiPrompt: {
      primary: '讲讲这排厚厚的石头房子以前是做什么的',
      middle: '介绍俾斯麦兵营的历史，联系德国占领青岛的背景',
      high: '分析德式军营建筑的技术特征与殖民历史的关系'
    },
    tasks: [
      { type: 'observe', text: '找出建筑上的"矛"和"盾"标志' },
      { type: 'think', text: '兵营为什么会变成大学教室？' }
    ]
  },
  museum: {
    id: 'museum',
    name: '中国海洋大学鱼山校区海洋生物博物馆',
    coord: [120.3360, 36.0640],
    category: 'education',
    tags: ['科普', '海洋', '博物馆'],
    title: '海洋生物博物馆',
    photoAlt: '挂有海洋生物博物馆馆名的拱形入口',
    photoPosition: '50% 73%',
    source: 'https://news.ouc.edu.cn/2024/1024/c98a117652/page.htm',
    shortDesc: '从潮间带到深海，馆内收藏 700 余种、3000 余件标本。参观时可以观察体长 12.98 米的布氏鲸标本。',
    estimatedStay: 25,
    studyHighlights: '布氏鲸标本、深海热液场景、从寒武纪到现代的生命进化',
    suitableGrades: ['primary_1_3', 'primary_4_6', 'middle_school', 'high_school'],
    relatedSubjects: ['生物', '地理', '化学'],
    aiPrompt: {
      primary: '用有趣的方式介绍博物馆里的布氏鲸标本，并说明鲸是什么动物',
      middle: '介绍博物馆的镇馆之宝和海洋生物多样性',
      high: '分析海洋生物的进化脉络，联系生物分类学'
    },
    tasks: [
      { type: 'observe', text: '找到布氏鲸标本，目测它的长度' },
      { type: 'think', text: '为什么海洋生物标本对科学研究很重要？' },
      { type: 'explore', text: '找出一种你从未见过的海洋生物并了解它' }
    ]
  },
  liulou: {
    id: 'liulou',
    name: '六二楼',
    coord: [120.3375, 36.0645],
    category: 'history',
    tags: ['历史', '建筑', '红色文化'],
    photoAlt: '鱼山校门内六二楼的红瓦屋面与中央塔楼',
    photoPosition: '50% 34%',
    source: 'https://news.ouc.edu.cn/2021/1109/c309a107618/page.htm',
    shortDesc: '1921 年建成，中央塔楼与拱形门廊辨识度很高。楼名纪念 1949 年 6 月 2 日青岛解放。',
    estimatedStay: 15,
    studyHighlights: '日本中学建筑遗存、青岛解放纪念、塔堡式建筑风格',
    suitableGrades: ['primary_4_6', 'middle_school', 'high_school'],
    relatedSubjects: ['历史', '政治', '地理'],
    aiPrompt: {
      primary: '用简单故事讲讲这座楼为什么叫"六二楼"',
      middle: '介绍六二楼的历史，联系抗日战争和青岛解放',
      high: '分析六二楼的建筑风格演变与城市记忆的承载'
    },
    tasks: [
      { type: 'observe', text: '找出六二楼的塔楼和拱形门廊' },
      { type: 'think', text: '"六二"这个日期有什么特殊意义？' },
      { type: 'explore', text: '对比六二楼与胜利楼建筑风格的异同' }
    ]
  },
  shengli: {
    id: 'shengli',
    name: '胜利楼',
    coord: [120.3380, 36.0642],
    category: 'history',
    tags: ['历史', '建筑', '城市记忆'],
    photoAlt: '樱花枝后方的胜利楼外立面',
    source: 'https://archives.ouc.edu.cn/2017/0823/c9751a69246/page.htm',
    shortDesc: '在六二楼后方，建成时是青岛日本中学的学生宿舍。抗战胜利后用作山东大学校舍，至今仍可辨认其塔楼和横向展开的立面。',
    estimatedStay: 10,
    studyHighlights: '日占时期建筑、抗战胜利纪念',
    suitableGrades: ['primary_4_6', 'middle_school', 'high_school'],
    relatedSubjects: ['历史', '政治'],
    aiPrompt: {
      primary: '讲讲胜利楼为什么叫"胜利"',
      middle: '联系抗战胜利的历史，介绍胜利楼的意义',
      high: '分析胜利楼从日本中学到行政中枢的功能变迁'
    },
    tasks: [
      { type: 'observe', text: '观察胜利楼的横向建筑结构' },
      { type: 'think', text: '六二楼和胜利楼的名字分别纪念什么？' }
    ]
  },
  yiduo: {
    id: 'yiduo',
    name: '一多楼',
    coord: [120.3370, 36.0635],
    category: 'history',
    tags: ['历史', '红色文化', '名人故居'],
    photoAlt: '一多楼外立面的窗格与石砌墙基',
    source: 'https://news.ouc.edu.cn/2024/1024/c91a117634/page.htm',
    shortDesc: '这座小楼始建于 1903 年。闻一多在国立青岛大学任教期间曾居住于此，如今设有专题展与书房复原场景。',
    estimatedStay: 15,
    studyHighlights: '闻一多故居与书房复原、红色血脉传承、百年建筑变迁',
    suitableGrades: ['middle_school', 'high_school'],
    relatedSubjects: ['历史', '语文', '政治'],
    aiPrompt: {
      primary: '用故事讲讲闻一多先生住在这里的时候做了什么',
      middle: '介绍闻一多先生与一多楼的故事，联系爱国主义精神',
      high: '分析闻一多的诗歌创作与时代背景，思考文人的家国情怀'
    },
    tasks: [
      { type: 'observe', text: '找出闻一多书房复原场景中的细节' },
      { type: 'think', text: '为什么这栋楼被命名为"一多楼"？' },
      { type: 'explore', text: '闻一多的《死水》创作背景是什么？' }
    ]
  },
  baguan: {
    id: 'baguan',
    name: '八关山',
    coord: [120.3395, 36.0625],
    category: 'nature',
    tags: ['自然', '文学', '观景'],
    photoAlt: '从八关山望去的青岛红瓦建筑与海湾',
    source: 'https://news.ouc.edu.cn/2012/0523/c98a92728/page.htm',
    shortDesc: '鱼山校园内的山体景观，设有八关台与观景平台。登高可对照青岛老城的红瓦建筑与海湾地貌。',
    estimatedStay: 15,
    studyHighlights: '名人故居群落、现代文学黄金时代、红瓦绿树城市全景',
    suitableGrades: ['primary_4_6', 'middle_school', 'high_school'],
    relatedSubjects: ['语文', '地理', '历史'],
    aiPrompt: {
      primary: '讲讲从这座小山上能看到什么美景',
      middle: '介绍八关山与文学名家的故事，联系现代文学史',
      high: '分析八关山文化地标的形成与城市人文地理的关系'
    },
    tasks: [
      { type: 'observe', text: '登顶后找出栈桥和第一海水浴场' },
      { type: 'think', text: '为什么这么多文学家选择住在八关山附近？' },
      { type: 'explore', text: '了解一位曾在八关山居住的文化名人' }
    ]
  },
  yinghai: {
    id: 'yinghai',
    name: '樱海路',
    coord: [120.3385, 36.0628],
    category: 'nature',
    tags: ['自然', '季节性景观', '文学'],
    photoAlt: '樱海路沿线的樱花与路牌',
    photoPosition: '50% 72%',
    source: 'pdfs/景点史料.pdf',
    shortDesc: '鱼山校区的季节性景观。春天沿路可观察樱花的花瓣、花序以及花开时校园道路的变化。',
    estimatedStay: 10,
    studyHighlights: '樱花品种识别、季节性自然观察',
    suitableGrades: ['primary_1_3', 'primary_4_6', 'middle_school', 'high_school'],
    relatedSubjects: ['生物', '语文'],
    aiPrompt: {
      primary: '用童话般的语言描述这条路春天的样子',
      middle: '介绍樱海路的樱花品种和文学意象',
      high: '从植物学和文学角度分析樱花在校园文化中的意义'
    },
    tasks: [
      { type: 'observe', text: '辨别樱花的花瓣形态和颜色' },
      { type: 'think', text: '为什么这条路叫"樱海路"而不是"樱花路"？' }
    ]
  },
  library: {
    id: 'library',
    name: '中国海洋大学鱼山校区图书馆',
    title: '鱼山校区图书馆',
    photoAlt: '中国海洋大学鱼山校区图书馆',
    source: 'https://library.ouc.edu.cn/Home/Newsdetail/915',
    coord: [120.3355, 36.0638],
    category: 'education',
    tags: ['科普', '文献', '建筑'],
    shortDesc: '校区内的文献阅览与自习空间，设有中文社科、自然科学、外文图书和现刊阅览区。',
    estimatedStay: 10,
    studyHighlights: '阅览空间、文献检索和图书分类',
    suitableGrades: ['primary_4_6', 'middle_school', 'high_school'],
    relatedSubjects: ['历史', '语文'],
    aiPrompt: {
      primary: '介绍鱼山馆里可以怎样找到想看的书',
      middle: '介绍图书馆如何按学科组织馆藏',
      high: '说明如何借助图书馆开展海洋主题文献调查'
    },
    tasks: [
      { type: 'observe', text: '查看楼层分布，找到一个自然科学阅览区' },
      { type: 'think', text: '选一个海洋问题，想一想要检索哪些关键词' }
    ]
  }
};

export function spotMatches(spot, query) {
  const title = [spot.name, spot.title, CATEGORY_CONFIG[spot.category].label, ...spot.tags].filter(Boolean).join(' ');
  return title.toLowerCase().includes(query.trim().toLowerCase());
}

export const ROUTES = [
  {
    id: 'history',
    name: '百年校史之旅',
    icon: 'landmark',
    description: '穿越百年海大，探访德式建筑群与红色记忆',
    estimatedTime: 90,
    spotIds: ['gate', 'bismarck', 'liulou', 'shengli', 'yiduo', 'baguan'],
    tags: ['历史', '建筑', '红色文化'],
    gradeRecommend: ['middle_school', 'high_school']
  },
  {
    id: 'science',
    name: '海洋科学探索',
    icon: 'microscope',
    description: '探索海洋奥秘，体验科研魅力',
    estimatedTime: 60,
    spotIds: ['gate', 'museum', 'library', 'yinghai'],
    tags: ['科普', '海洋', '自然'],
    gradeRecommend: ['primary_4_6', 'middle_school', 'high_school']
  },
  {
    id: 'nature',
    name: '山海诗意行',
    icon: 'leaf',
    description: '漫步八关山，徜徉樱海路',
    estimatedTime: 70,
    spotIds: ['gate', 'yinghai', 'baguan', 'bismarck'],
    tags: ['自然', '文学', '观景'],
    gradeRecommend: ['primary_1_3', 'primary_4_6', 'middle_school', 'high_school']
  },
  {
    id: 'classic',
    name: '经典全景游',
    icon: 'star',
    description: '全方位体验海大风采',
    estimatedTime: 120,
    spotIds: ['gate', 'bismarck', 'liulou', 'museum', 'yiduo', 'baguan'],
    tags: ['全面', '经典'],
    gradeRecommend: ['primary_4_6', 'middle_school', 'high_school']
  }
];
