window.SEED_DATA = {
  internet: [
    {
      id: 1, company: '字节跳动', job: '后端开发工程师（基础架构）',
      stage: 'interview1', date: '2026-04-01', lastActive: '2天前',
      resume: '简历v3-后端',
      timeline: [
        { type:'delivery',     label:'已投递',      detail:'2026-04-01  投递平台：校招官网' },
        { type:'assessment', label:'笔试',         detail:'2026-04-05  · 90 分钟算法题' },
        { type:'interview', label:'一面',         detail:'2026-04-12  · 技术面 · 视频 · 45min' },
      ],
      profile: {
        industry: '互联网',
        links: [
          { title: '26届校招官网', url: 'https://jobs.bytedance.com/campus' },
          { title: '公众号宣发推文', url: 'https://mp.weixin.qq.com/...' },
        ],
        keywords: '后端 分布式 基础架构',
        notes: '投了 5 个部门，优先级：飞书 > 抖音 > 商业化\n据说技术面很注重手写代码，要刷 LeetCode 中等难度。',
      }
    },
    {
      id: 2, company: '美团', job: '算法工程师（到家事业群）',
      stage: 'tested', date: '2026-04-03', lastActive: '5天前',
      resume: '简历v2-算法',
      timeline: [
        { type:'delivery',     label:'已投递',   detail:'2026-04-03  投递平台：美团招聘' },
        { type:'assessment', label:'测评',     detail:'2026-04-08  · 80min 笔试 + 编程题' },
      ],
      profile: {
        industry: '互联网',
        links: [{ title: '美团校招', url: 'https://campus.meituan.com' }],
        keywords: '算法 推荐 NLP',
        notes: '笔试难度不大，主要考基础数据结构。',
      }
    },
    {
      id: 3, company: '腾讯', job: '客户端开发（IEG 互动娱乐）',
      stage: 'oc', date: '2026-03-15', lastActive: '今天',
      resume: '简历v1-客户端',
      timeline: [
        { type:'delivery',     label:'已投递',   detail:'2026-03-15' },
        { type:'interview', label:'一面',     detail:'2026-03-20  技术面' },
        { type:'interview', label:'二面',     detail:'2026-03-27  技术面 + 需求讨论' },
        { type:'interview', label:'三面 HR',  detail:'2026-04-03' },
        { type:'final', label:'OC',       detail:'2026-04-15  ✓ 已发 Offer' },
      ],
      profile: {
        industry: '互联网',
        links: [{ title: '腾讯校招', url: 'https://join.qq.com/campus.html' }],
        keywords: 'iOS 游戏客户端',
        notes: '',
      }
    },
    {
      id: 4, company: '阿里巴巴', job: 'Java 开发（淘天集团）',
      stage: 'rejected', date: '2026-03-20', lastActive: '12天前',
      resume: '简历v3-后端',
      timeline: [
        { type:'delivery',     label:'已投递',   detail:'2026-03-20' },
        { type:'interview', label:'一面',     detail:'2026-03-25  视频 · 50min' },
        { type:'final', label:'二面挂',   detail:'2026-04-01  遗憾结束 · 主要差在系统设计' },
      ],
      profile: {
        industry: '互联网',
        links: [
          { title: '阿里校招', url: 'https://campus.alibaba.com' },
        ],
        keywords: 'Java 微服务 分布式',
        notes: '二面没答上分布式事务的细节，后续需要补充 Seata / TCC 相关知识。',
      }
    },
    {
      id: 5, company: '网易', job: '游戏策划（雷火事业群）',
      stage: 'applied', date: '2026-04-10', lastActive: '8天前',
      resume: '简历v1-产品方向',
      timeline: [
        { type:'delivery', label:'已投递', detail:'2026-04-10' },
      ],
      profile: {
        industry: '互联网',
        links: [{ title: '网易校招', url: 'https://campus.163.com' }],
        keywords: '游戏策划 关卡设计',
        notes: '',
      }
    },
    {
      id: 6, company: '快手', job: '数据工程师',
      stage: 'interview2', date: '2026-03-28', lastActive: '3天前',
      resume: '简历v2-数据',
      timeline: [
        { type:'delivery',     label:'已投递',   detail:'2026-03-28' },
        { type:'assessment', label:'笔试',     detail:'2026-04-02' },
        { type:'interview', label:'一面',     detail:'2026-04-08  数据开发 · 45min' },
        { type:'interview', label:'二面',     detail:'2026-04-16  等待结果' },
      ],
      profile: {
        industry: '互联网',
        links: [{ title: '快手校招', url: 'https://campus.kuaishou.cn' }],
        keywords: '大数据 Spark Flink',
        notes: '二面刚结束，面试官比较关注项目经历中的数据规模。',
      }
    },
    {
      id: 7, company: '京东', job: '前端开发',
      stage: 'tested', date: '2026-04-05', lastActive: '13天前',
      resume: '简历v2-前端',
      timeline: [
        { type:'delivery',     label:'已投递',   detail:'2026-04-05' },
        { type:'assessment', label:'测评',     detail:'2026-04-09' },
      ],
      profile: {
        industry: '互联网',
        links: [{ title: '京东校招', url: 'https://campus.jd.com' }],
        keywords: '前端 React TypeScript',
        notes: '',
      }
    },
    {
      id: 8, company: '滴滴', job: '后端开发（出行安全）',
      stage: 'applied', date: '2026-04-15', lastActive: '3天前',
      resume: '简历v3-后端',
      timeline: [
        { type:'delivery', label:'已投递', detail:'2026-04-15' },
      ],
      profile: {
        industry: '互联网',
        links: [{ title: '滴滴校招', url: 'https://campus.didiglobal.com' }],
        keywords: '后端 安全 风控',
        notes: '',
      }
    },
  ],
  manufacturing: [
    {
      id: 101, company: '华为', job: '软件开发工程师（终端 BG）',
      stage: 'interview1', date: '2026-04-02', lastActive: '1天前',
      resume: '简历v3-后端',
      timeline: [
        { type:'delivery',     label:'已投递',   detail:'2026-04-02' },
        { type:'assessment', label:'笔试',     detail:'2026-04-06' },
        { type:'interview', label:'一面',     detail:'2026-04-14  部门面 · 1.5h' },
      ],
      profile: {
        industry: '制造业',
        links: [{ title: '华为校园招聘', url: 'https://career.huawei.com/reccampportal' }],
        keywords: 'C++ 嵌入式 终端',
        notes: '华为流程比较长，通常 5-6 轮。',
      }
    },
    {
      id: 102, company: '比亚迪', job: '整车控制器软件工程师',
      stage: 'tested', date: '2026-04-07', lastActive: '11天前',
      resume: '简历v1-嵌入式',
      timeline: [
        { type:'delivery',     label:'已投递',   detail:'2026-04-07' },
        { type:'assessment', label:'笔试',     detail:'2026-04-10' },
      ],
      profile: {
        industry: '制造业',
        links: [{ title: '比亚迪招聘', url: 'https://zhaopin.byd.com' }],
        keywords: '嵌入式 CAN AutoSAR',
        notes: '',
      }
    },
    {
      id: 103, company: 'OPPO', job: '系统软件工程师',
      stage: 'applied', date: '2026-04-12', lastActive: '6天前',
      resume: '简历v2-系统',
      timeline: [
        { type:'delivery', label:'已投递', detail:'2026-04-12' },
      ],
      profile: {
        industry: '制造业',
        links: [{ title: 'OPPO 校招', url: 'https://careers.oppo.com' }],
        keywords: 'Linux 驱动 系统优化',
        notes: '',
      }
    },
    {
      id: 104, company: '宁德时代', job: '算法工程师（BMS）',
      stage: 'interview1', date: '2026-03-30', lastActive: '4天前',
      resume: '简历v2-算法',
      timeline: [
        { type:'delivery',     label:'已投递',   detail:'2026-03-30' },
        { type:'interview', label:'一面',     detail:'2026-04-08  技术面 · 1h' },
      ],
      profile: {
        industry: '制造业',
        links: [{ title: '宁德时代招聘', url: 'https://catl.jobs.feishu.cn' }],
        keywords: '控制算法 电池管理',
        notes: '一面感觉不错，等二面通知。',
      }
    },
  ],
  stateowned: [
    {
      id: 201, company: '中国移动', job: '软件工程师（云能力中心）',
      stage: 'tested', date: '2026-04-01', lastActive: '17天前',
      resume: '简历v3-后端',
      timeline: [
        { type:'delivery',     label:'已投递',   detail:'2026-04-01' },
        { type:'assessment', label:'笔试',     detail:'2026-04-05' },
      ],
      profile: {
        industry: '国企',
        links: [{ title: '中国移动校招', url: 'https://campus.10086.cn' }],
        keywords: '云计算 PaaS 微服务',
        notes: '国企面试风格偏稳，注意着装和礼仪。',
      }
    },
    {
      id: 202, company: '国家电网', job: '信息化管理（研究院）',
      stage: 'applied', date: '2026-04-08', lastActive: '10天前',
      resume: '简历v1-通用',
      timeline: [
        { type:'delivery', label:'已投递', detail:'2026-04-08' },
      ],
      profile: {
        industry: '国企',
        links: [{ title: '国家电网招聘', url: 'https://www.sgcc.com.cn/ztzl/zpzc' }],
        keywords: '信息化 项目管理',
        notes: '',
      }
    },
    {
      id: 203, company: '中国银行', job: '软件开发（科技条线）',
      stage: 'interview1', date: '2026-03-25', lastActive: '7天前',
      resume: '简历v2-金融科技',
      timeline: [
        { type:'delivery',     label:'已投递',   detail:'2026-03-25' },
        { type:'assessment', label:'笔试',     detail:'2026-03-30' },
        { type:'interview', label:'一面',     detail:'2026-04-11  综合面 · 1h' },
      ],
      profile: {
        industry: '国企',
        links: [{ title: '中国银行招聘', url: 'https://hr.boc.cn' }],
        keywords: '金融科技 Java 银行系统',
        notes: '面试官问了很多关于数据库优化的问题。',
      }
    },
  ],
};
