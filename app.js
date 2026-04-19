/**
 * 求职看板 — 本地持久化 + 新建公司 / 新建投递
 * localStorage key: jobSeekerBoard.v2
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'jobSeekerBoard.v2';
  const IDB_NAME = 'jobSeekerBoard';
  const IDB_STORE = 'resumeFiles';
  const IDB_VERSION = 1;
  const MAX_RESUME_MB = 12;
  const MAX_RESUME_BYTES = MAX_RESUME_MB * 1024 * 1024;
  const RESUME_ACCEPT =
    '.pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

  /**
   * 大模型经同源代理调用（见 proxy/server.js），浏览器不携带 API Key。
   * 请用「cd proxy && npm start」后访问 http://127.0.0.1:8780/ ，勿用 file:// 打开。
   */
  /** 须与上游 /v1/models 中 id 一致；你当前网关为 Gemini 系列 */
  const AI_CLIENT = {
    chatPath: '/api/chat',
    model: 'gemini-3-flash-preview',
  };

  /** 约束模型 Markdown，减少「列表项间空行 → 编号全变成 1」等问题 */
  const AI_OUTPUT_MD_RULES =
    '\n\n【排版与 Markdown 要求（须遵守）】\n' +
    '- 小节用 ## 标题；段落之间空一行即可。\n' +
    '- 有序列表用 `1.` `2.` …（英文句点）；**同一条连续列表内的条目之间不要空行**，否则前端会把每条都显示成「1.」。\n' +
    '- 每条下的「思路」「要点」等展开，用缩进一级的 `- ` 子列表写，不要把大段文字插在两条 `1.` `2.` 之间。\n' +
    '- 少量关键词用 **加粗** 强调即可。\n';

  /** AI 弹窗：保留原始 Markdown，便于「复制全文」与渲染 HTML 分离 */
  let lastAiMarkdownRaw = '';
  /** 最近一次 AI 结果类型：'' | 'jd' */
  let lastAiResultKind = '';
  /** JD 自检结果写入的目标投递 id */
  let lastJdResultAppId = null;
  /** 首页 Hero AI 入口：待执行的 kind，在「选择投递」弹窗中确认 */
  let pendingHomeAiKind = '';
  let markedAiOptionsApplied = false;

  function applyMarkedAiOptions() {
    if (markedAiOptionsApplied || typeof marked === 'undefined' || !marked) return;
    if (typeof marked.use === 'function') {
      marked.use({ breaks: true, gfm: true });
    } else if (typeof marked.setOptions === 'function') {
      marked.setOptions({ breaks: true, gfm: true });
    }
    markedAiOptionsApplied = true;
  }

  const STAGES = {
    applied: { label: '已投递未测评', cls: 'badge-neutral' },
    tested: { label: '已测评未面试', cls: 'badge-info' },
    interview1: { label: '已一面', cls: 'badge-accent' },
    interview2: { label: '已二面', cls: 'badge-accent' },
    rejected: { label: '二面挂', cls: 'badge-danger' },
    oc: { label: '已 OC', cls: 'badge-success' },
    withdrawn: { label: '已放弃', cls: 'badge-warning' },
  };

  const STAGE_KEYS = Object.keys(STAGES);

  const SECTION_LABELS = { internet: '互联网', manufacturing: '制造业', stateowned: '国企' };
  const SECTION_ORDER = ['internet', 'manufacturing', 'stateowned'];

  /** 时间线节点类型（存盘值；旧数据 apply 会迁移为 delivery） */
  function normalizeTimelineTypeKey(raw) {
    const s = String(raw || '').trim();
    if (s === 'apply') return 'delivery';
    if (s === 'delivery' || s === 'assessment' || s === 'interview' || s === 'final') return s;
    return 'interview';
  }

  /** 侧栏/面板用语：避免「主档」等内部词 */
  const COPY = {
    companySheet: '公司信息与链接',
    newCompany: '新建公司',
  };

  /** seed-data.js 未加载时的兜底演示数据 */
  const SEED_BUILTIN = {
    internet: [
      {
        id: 1,
        company: '示例科技',
        job: '后端开发工程师',
        stage: 'applied',
        date: '2026-04-18',
        lastActive: '今天',
        resume: '简历v1',
        timeline: [{ type: 'delivery', label: '已投递', detail: '2026-04-18  本地演示数据' }],
        profile: { industry: '互联网', links: [], keywords: '后端', notes: '可删除后自建真实记录。' },
      },
    ],
    manufacturing: [
      {
        id: 101,
        company: '示例制造',
        job: '嵌入式软件',
        stage: 'tested',
        date: '2026-04-10',
        lastActive: '3天前',
        resume: '',
        timeline: [
          { type: 'delivery', label: '已投递', detail: '2026-04-10' },
          { type: 'assessment', label: '测评', detail: '2026-04-12' },
        ],
        profile: { industry: '制造业', links: [], keywords: '', notes: '' },
      },
    ],
    stateowned: [
      {
        id: 201,
        company: '示例国企',
        job: '信息化岗',
        stage: 'applied',
        date: '2026-04-15',
        lastActive: '2天前',
        resume: '',
        timeline: [{ type: 'delivery', label: '已投递', detail: '2026-04-15' }],
        profile: { industry: '国企', links: [], keywords: '', notes: '' },
      },
    ],
  };

  function getSeed() {
    return typeof window !== 'undefined' && window.SEED_DATA ? window.SEED_DATA : SEED_BUILTIN;
  }

  let DATA = { internet: [], manufacturing: [], stateowned: [] };
  let COMPANIES = [];
  let nextAppId = 1;
  let nextCompanyId = 1;

  let currentSection = 'internet';
  let currentTab = 'all';
  let activeCardId = null;
  let panelMode = 'detail';
  let searchQuery = '';
  /** 主区视图：board 卡片网格 | timeline 时间线总览 */
  let mainView = 'board';

  function normalizeName(s) {
    return (s || '').trim().toLowerCase();
  }

  function esc(s) {
    if (s == null) return '';
    const d = document.createElement('div');
    d.textContent = String(s);
    return d.innerHTML;
  }

  function escAttr(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/</g, '&lt;');
  }

  function formatFileSize(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(2) + ' MB';
  }

  function idbOpen() {
    return new Promise(function (resolve, reject) {
      const r = indexedDB.open(IDB_NAME, IDB_VERSION);
      r.onerror = function () {
        reject(r.error);
      };
      r.onsuccess = function () {
        resolve(r.result);
      };
      r.onupgradeneeded = function (e) {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
    });
  }

  function idbPutResume(appId, file) {
    return idbOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.oncomplete = function () {
          db.close();
          resolve();
        };
        tx.onerror = function () {
          reject(tx.error);
        };
        tx.objectStore(IDB_STORE).put(file, appId);
      });
    });
  }

  function idbGetResume(appId) {
    return idbOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(appId);
        req.onsuccess = function () {
          const v = req.result || null;
          db.close();
          resolve(v);
        };
        req.onerror = function () {
          reject(req.error);
        };
      });
    });
  }

  function idbDeleteResume(appId) {
    return idbOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.close();
          resolve();
          return;
        }
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.oncomplete = function () {
          db.close();
          resolve();
        };
        tx.onerror = function () {
          reject(tx.error);
        };
        tx.objectStore(IDB_STORE).delete(appId);
      });
    });
  }

  function idbClearAllResumes() {
    return idbOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.close();
          resolve();
          return;
        }
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.oncomplete = function () {
          db.close();
          resolve();
        };
        tx.onerror = function () {
          reject(tx.error);
        };
        tx.objectStore(IDB_STORE).clear();
      });
    });
  }

  function findApplicationById(appId) {
    for (let i = 0; i < 3; i++) {
      const sec = ['internet', 'manufacturing', 'stateowned'][i];
      const app = DATA[sec].find(function (a) {
        return a.id === appId;
      });
      if (app) return app;
    }
    return null;
  }

  function sectionOfApplication(app) {
    for (let i = 0; i < 3; i++) {
      const sec = ['internet', 'manufacturing', 'stateowned'][i];
      if (DATA[sec].some(function (a) {
        return a.id === app.id;
      })) {
        return sec;
      }
    }
    return currentSection;
  }

  function formatCompanyContextForPrompt(app) {
    const co = app.companyId != null ? getCompany(app.companyId) : null;
    const lines = [];
    lines.push('赛道：' + SECTION_LABELS[sectionOfApplication(app)]);
    if (co) {
      if (co.keywords) lines.push('意向关键词（我填的）：' + co.keywords);
      if (co.notes) lines.push('公司备注（我填的）：' + co.notes);
      if (co.links && co.links.length) {
        lines.push('校招/相关链接：');
        co.links.forEach(function (l) {
          lines.push('- ' + (l.title || '链接') + '：' + (l.url || ''));
        });
      } else {
        lines.push('校招链接：（尚未在「公司信息与链接」中填写）');
      }
    } else {
      lines.push('（暂无独立公司记录，仅根据投递卡片信息回答。）');
    }
    return lines.join('\n');
  }

  function buildAiPrompt(app, kind) {
    const st = STAGES[app.stage] || STAGES.applied;
    const stageLabel = st.label;
    const sectorLabel = SECTION_LABELS[sectionOfApplication(app)];
    const ctx = formatCompanyContextForPrompt(app);

    if (kind === 'research') {
      return (
        '你是一名参加中国大陆校招的应届生。请根据我提供的信息，用 **Markdown** 输出一份「公司与岗位调研」要点，语气务实，总字数约 600～900 字。\n\n' +
        '【我的投递】\n' +
        '- 公司：' +
        app.company +
        '\n' +
        '- 岗位：' +
        app.job +
        '\n' +
        '- 行业分区：' +
        sectorLabel +
        '\n' +
        '- 当前阶段：' +
        stageLabel +
        '\n' +
        '- 投递日期：' +
        app.date +
        '\n\n' +
        '【我在看板里维护的上下文】\n' +
        ctx +
        '\n\n' +
        '【请输出】\n' +
        '1）公司业务与产品/部门大致画像（可结合公开信息合理推断，并标注「推断」）\n' +
        '2）该岗位技术面常见方向与关键词\n' +
        '3）面试前我应补充准备的 3 个具体问题\n' +
        '4）若参加 HR/综合面，适合反向提问公司的 3 个问题\n' +
        AI_OUTPUT_MD_RULES
      );
    }
    if (kind === 'interview') {
      return (
        '你是校招面试辅导教练。请用中文、条目化回答。\n\n' +
        '【背景】\n' +
        '公司：' +
        app.company +
        '\n' +
        '岗位：' +
        app.job +
        '\n' +
        '当前阶段：' +
        stageLabel +
        '\n' +
        '行业分区：' +
        sectorLabel +
        '\n\n' +
        '【我在看板中的备注与链接】\n' +
        ctx +
        '\n\n' +
        '【请生成】\n' +
        '1）技术面常见追问 5 条，每条附 2～4 句答题思路（结合岗位方向）\n' +
        '2）HR/综合面常见问题 4 条及简短示范回答要点\n' +
        '3）若被深挖项目/实习，建议我准备的故事线（STAR 提纲即可）\n' +
        AI_OUTPUT_MD_RULES
      );
    }
    return '';
  }

  /**
   * JD 要点提取 + 匹配度自检（与「公司调研」区分：仅结构化 JD，不展开业务画像）。
   * 模型须在文末输出 ```jdcheck` JSON 块，供前端生成本地勾选清单。
   */
  function buildJdAnalysisPrompt(app, jdText) {
    const st = STAGES[app.stage] || STAGES.applied;
    const sectorLabel = SECTION_LABELS[sectionOfApplication(app)];
    const ctx = formatCompanyContextForPrompt(app);
    return (
      '你是校招求职助手。用户会粘贴一份「职位描述 JD」全文（可能含岗位职责、任职资格、加分项等）。请只做 **JD 结构化要点**，不要做公司业务画像展开（那属于另一条「公司/岗位调研」任务）。\n\n' +
      '【岗位锚点】\n' +
      '- 公司：' +
      app.company +
      '\n' +
      '- 岗位：' +
      app.job +
      '\n' +
      '- 行业分区：' +
      sectorLabel +
      '\n' +
      '- 当前阶段：' +
      st.label +
      '\n\n' +
      '【看板里已有上下文（用于对齐 JD 用词；勿编造用户未提供的信息）】\n' +
      ctx +
      '\n\n' +
      '【粘贴的 JD 原文】\n' +
      jdText +
      '\n\n' +
      '【输出要求 — 严格两段】\n' +
      '第一部分：使用 **Markdown**（简体中文），须包含且仅用于阅读理解的以下小节标题：\n' +
      '## 硬技能与技术栈\n' +
      '## 软要求与素质\n' +
      '## 可能考察点\n' +
      '（可加「加分项 / 红线」小节；条目清晰，避免与后文 JSON 完全重复堆砌。）\n\n' +
      '第二部分：**必须**在第一部分结束后，单独起一行写三个英文减号组成的水平线 `---`，然后紧跟唯一一个 fenced code block：语言标记必须是 `jdcheck`，块内 **仅有** 一个 JSON 对象，形如：\n' +
      '{"hard":["…"],"soft":["…"],"exam":["…"]}\n' +
        '三个数组字符串应覆盖上文各小节要点，每条简短（建议 ≤40 字），每类 3～12 条；合法 JSON、双引号、无尾逗号、不要有注释或其它文字。\n' +
        AI_OUTPUT_MD_RULES
    );
  }

  function buildJdPromptForClipboard(app) {
    return buildJdAnalysisPrompt(
      app,
      '（请把本段整段替换为你手中的 JD 全文；若只有链接说明，可把链接与摘录要点写在此处）'
    );
  }

  /** 从模型返回中拆出展示用 Markdown 与 jdcheck JSON；失败时 checklist 为 null */
  function splitJdModelResponse(raw) {
    const s = String(raw || '');
    const re = /\r?\n---\s*\r?\n```\s*(?:jdcheck|json)\s*\r?\n([\s\S]*?)\r?\n```\s*$/i;
    const m = s.match(re);
    if (!m) return { displayMarkdown: s.trimEnd(), checklist: null };
    let checklist = null;
    try {
      const j = JSON.parse(m[1].trim());
      checklist = {
        hard: Array.isArray(j.hard) ? j.hard.map(String) : [],
        soft: Array.isArray(j.soft) ? j.soft.map(String) : [],
        exam: Array.isArray(j.exam) ? j.exam.map(String) : [],
      };
    } catch {
      checklist = null;
    }
    const displayMarkdown = s.slice(0, m.index).trimEnd();
    return { displayMarkdown, checklist };
  }

  function renderJdChecklistHtml(c) {
    const parts = [];
    function group(title, key, items) {
      if (!items || !items.length) return;
      parts.push(
        '<div class="ai-jd-group"><div class="ai-jd-group-title">' +
        esc(title) +
        '</div><ul class="ai-jd-list">'
      );
      items.forEach(function (text, i) {
        const t = String(text).trim();
        if (!t) return;
        const id = 'jd-cb-' + key + '-' + i;
        parts.push(
          '<li><label class="ai-jd-row" for="' +
          id +
          '"><input type="checkbox" class="ai-jd-cb" id="' +
          id +
          '" data-jd-cat="' +
          escAttr(key) +
          '" data-jd-text="' +
          escAttr(t) +
          '" /><span>' +
          esc(t) +
          '</span></label></li>'
        );
      });
      parts.push('</ul></div>');
    }
    group('硬技能（勾选表示我具备）', 'hard', c.hard);
    group('软要求 / 素质（勾选表示我具备）', 'soft', c.soft);
    group('可能考察点（勾选表示我有把握）', 'exam', c.exam);
    if (!parts.length) {
      return (
        '<div class="ai-jd-check-wrap"><p class="form-hint">未生成可勾选清单，请直接使用上文 Markdown 整理投递备注。</p></div>'
      );
    }
    return (
      '<div class="ai-jd-check-wrap">' +
      '<div class="detail-section-title" style="margin-bottom:8px">匹配度自检</div>' +
      '<p class="form-hint" style="margin-bottom:12px">未勾选将记入「待补强」；勾选记入「具备」。点击下方可将结果<strong>追加</strong>到该投递的「投递备注」。</p>' +
      parts.join('') +
      '<button type="button" class="btn-primary-modal ai-jd-append-btn">将勾选结果追加到投递备注</button>' +
      '</div>'
    );
  }

  function appendJdSelfcheckToApplicationNotes(appId) {
    const app = findApplicationById(appId);
    if (!app) {
      showToast('找不到对应投递');
      return;
    }
    const wrap = document.querySelector('#ai-result-extra .ai-jd-check-wrap');
    if (!wrap) return;
    const have = [];
    const lack = [];
    wrap.querySelectorAll('input.ai-jd-cb').forEach(function (cb) {
      const t = (cb.dataset && cb.dataset.jdText) || '';
      if (!t) return;
      if (cb.checked) have.push(t);
      else lack.push(t);
    });
    const stamp = new Date().toISOString().slice(0, 10);
    let block = '\n\n【JD自检 ' + stamp + '】\n';
    block += '具备：' + (have.length ? have.join('；') : '（无）') + '\n';
    block += '待补强：' + (lack.length ? lack.join('；') : '（无）') + '\n';
    if (typeof app.applicationNotes !== 'string') app.applicationNotes = '';
    const prev = app.applicationNotes.trim();
    app.applicationNotes = prev ? prev + block : block.trim();
    saveState();
    showToast('已追加到投递备注');
    if (activeCardId === appId && panelMode === 'detail') {
      const content = document.getElementById('panel-content');
      if (content) renderDetailContent(content, app);
    }
    refreshBoardOrTimeline();
  }

  function flattenAppsWithSection() {
    const out = [];
    ['internet', 'manufacturing', 'stateowned'].forEach(function (sec) {
      DATA[sec].forEach(function (app) {
        out.push({ app: app, sec: sec });
      });
    });
    return out;
  }

  function sortAppsForPicker(rows) {
    return rows.slice().sort(function (a, b) {
      const d = String(b.app.date || '').localeCompare(String(a.app.date || ''));
      if (d !== 0) return d;
      const c = String(a.app.company || '').localeCompare(String(b.app.company || ''));
      if (c !== 0) return c;
      return String(a.app.job || '').localeCompare(String(b.app.job || ''));
    });
  }

  function renderAiPickAppList(filterStr) {
    const host = document.getElementById('ai-pick-list');
    if (!host) return;
    const q = (filterStr || '').trim().toLowerCase();
    const rows = sortAppsForPicker(flattenAppsWithSection()).filter(function (r) {
      if (!q) return true;
      const hay = (r.app.company + ' ' + r.app.job).toLowerCase();
      return hay.indexOf(q) !== -1;
    });
    if (!rows.length) {
      host.innerHTML =
        '<p class="form-hint" style="padding:16px;margin:0">暂无投递或没有匹配项。可先「新建投递」，或清空筛选。</p>';
      return;
    }
    host.innerHTML = rows
      .map(function (r) {
        return (
          '<button type="button" class="ai-pick-row" data-app-id="' +
          r.app.id +
          '" role="option">' +
          '<span class="ai-pick-sector">' +
          esc(SECTION_LABELS[r.sec]) +
          '</span>' +
          '<span class="ai-pick-main"><span class="ai-pick-co">' +
          esc(r.app.company) +
          '</span><span class="ai-pick-sep">·</span><span class="ai-pick-job">' +
          esc(r.app.job) +
          '</span></span>' +
          '<span class="ai-pick-date">' +
          esc(r.app.date || '') +
          '</span>' +
          '</button>'
        );
      })
      .join('');
  }

  function cancelHomeAiPick() {
    pendingHomeAiKind = '';
  }

  function openHomeAiPicker(kind) {
    pendingHomeAiKind = kind;
    const lab = {
      research: '公司/岗位调研',
      interview: '面试准备',
      jd: 'JD 要点与匹配自检',
    };
    const titleEl = document.getElementById('ai-pick-title');
    if (titleEl) titleEl.textContent = '选择投递 · ' + (lab[kind] || '');
    const f = document.getElementById('ai-pick-filter');
    if (f) f.value = '';
    renderAiPickAppList('');
    openModal('modal-ai-pick-app');
  }

  function runHomeAiAfterPick(appId) {
    const kind = pendingHomeAiKind;
    const app = findApplicationById(appId);
    if (!app || !kind) {
      cancelHomeAiPick();
      closeModal('modal-ai-pick-app');
      return;
    }
    closeModal('modal-ai-pick-app');
    cancelHomeAiPick();
    if (kind === 'jd') {
      openJdModal(appId);
      return;
    }
    const prompt = buildAiPrompt(app, kind);
    const labels = { research: '调研', interview: '面试' };
    showToast('正在请求大模型…');
    callLlm(prompt)
      .then(function (text) {
        showAiResultModal('AI · ' + (labels[kind] || kind), text, {});
      })
      .catch(function (err) {
        alert((err && err.message) || String(err));
      });
  }

  function openJdModal(appId) {
    document.getElementById('ai-jd-app-id').value = String(appId);
    const ta = document.getElementById('ai-jd-paste');
    if (ta) ta.value = '';
    openModal('modal-ai-jd');
  }

  function submitJdAnalysis() {
    const appId = Number(document.getElementById('ai-jd-app-id').value);
    const ta = document.getElementById('ai-jd-paste');
    const jdText = (ta && ta.value || '').trim();
    if (!jdText) {
      alert('请先粘贴 JD 或职位说明');
      return;
    }
    const app = findApplicationById(appId);
    if (!app) return;
    const btn = document.getElementById('ai-jd-submit');
    const prompt = buildJdAnalysisPrompt(app, jdText);
    if (btn) btn.disabled = true;
    showToast('正在请求大模型…');
    callLlm(prompt)
      .then(function (raw) {
        closeModal('modal-ai-jd');
        if (ta) ta.value = '';
        const split = splitJdModelResponse(raw);
        showAiResultModal('AI · JD 要点与匹配自检', split.displayMarkdown, {
          kind: 'jd',
          checklist: split.checklist,
          appId: appId,
        });
      })
      .catch(function (err) {
        alert((err && err.message) || String(err));
      })
      .finally(function () {
        if (btn) btn.disabled = false;
      });
  }

  function copyTextToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(
        function () {
          return true;
        },
        function () {
          return legacyCopy(text);
        }
      );
    }
    return Promise.resolve(legacyCopy(text));
  }

  function legacyCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  }

  function showToast(message) {
    let host = document.getElementById('toast-host');
    if (!host) {
      host = document.createElement('div');
      host.id = 'toast-host';
      document.body.appendChild(host);
    }
    const t = document.createElement('div');
    t.className = 'app-toast';
    t.textContent = message;
    host.appendChild(t);
    requestAnimationFrame(function () {
      setTimeout(function () {
        t.classList.add('app-toast-out');
        setTimeout(function () {
          if (t.parentNode) t.remove();
        }, 280);
      }, 2200);
    });
  }

  function callLlm(userContent) {
    return fetch(AI_CLIENT.chatPath, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: AI_CLIENT.model,
        messages: [{ role: 'user', content: userContent }],
        temperature: 0.6,
      }),
    }).then(function (res) {
      return res.text().then(function (raw) {
        if (!res.ok) {
          let msg = res.status + ' ' + res.statusText;
          try {
            const j = JSON.parse(raw);
            if (j.error && (j.error.message || j.error.msg)) msg = j.error.message || j.error.msg;
          } catch {
            if (raw) msg = raw.slice(0, 280);
          }
          throw new Error(msg);
        }
        const data = JSON.parse(raw);
        const content =
          data.choices &&
          data.choices[0] &&
          data.choices[0].message &&
          data.choices[0].message.content;
        if (content == null || content === '') throw new Error('模型返回为空');
        return String(content);
      });
    });
  }

  /** 模型常在有序列表项之间插空行，导致多个 <ol> 每项都显示为 1. */
  function isSkippableBetweenListEl(node) {
    if (!node || node.nodeType !== 1) return false;
    const t = node.tagName;
    if (t !== 'P' && t !== 'DIV') return false;
    const txt = (node.textContent || '').replace(/\u00a0/g, ' ').trim();
    return txt.length === 0;
  }

  function mergeAdjacentBrokenOrderedLists(container) {
    let el = container.firstElementChild;
    while (el) {
      if (el.tagName === 'OL' && el.children.length === 1) {
        let n = el.nextElementSibling;
        while (n) {
          if (isSkippableBetweenListEl(n)) {
            const rm = n;
            n = n.nextElementSibling;
            rm.remove();
            continue;
          }
          if (n.tagName !== 'OL' || n.children.length !== 1) break;
          while (n.firstChild) {
            el.appendChild(n.firstChild);
          }
          const rm = n;
          n = n.nextElementSibling;
          rm.remove();
        }
      }
      el = el.nextElementSibling;
    }
  }

  function showAiResultModal(title, text, options) {
    options = options || {};
    lastAiResultKind = options.kind || '';
    lastJdResultAppId = options.kind === 'jd' && options.appId != null ? Number(options.appId) : null;
    lastAiMarkdownRaw = text == null ? '' : String(text);
    document.getElementById('ai-result-title').textContent = title;
    const body = document.getElementById('ai-result-body');
    const extra = document.getElementById('ai-result-extra');
    if (extra) {
      extra.innerHTML = '';
      extra.hidden = true;
    }
    if (!body) return;
    if (
      typeof marked !== 'undefined' &&
      marked &&
      typeof marked.parse === 'function' &&
      typeof DOMPurify !== 'undefined' &&
      DOMPurify &&
      typeof DOMPurify.sanitize === 'function'
    ) {
      try {
        applyMarkedAiOptions();
        const rawHtml = marked.parse(lastAiMarkdownRaw);
        body.className = 'ai-result-md';
        const wrap = document.createElement('div');
        wrap.innerHTML = rawHtml;
        mergeAdjacentBrokenOrderedLists(wrap);
        body.innerHTML = DOMPurify.sanitize(wrap.innerHTML);
        body.querySelectorAll('a[href]').forEach(function (a) {
          a.setAttribute('rel', 'noopener noreferrer');
          a.setAttribute('target', '_blank');
        });
      } catch (_e) {
        body.className = 'ai-result-md ai-result-md-fallback';
        body.textContent = lastAiMarkdownRaw;
      }
    } else {
      body.className = 'ai-result-md ai-result-md-fallback';
      body.textContent = lastAiMarkdownRaw;
    }
    if (extra && lastAiResultKind === 'jd') {
      extra.hidden = false;
      if (options.checklist && (options.checklist.hard.length || options.checklist.soft.length || options.checklist.exam.length)) {
        extra.innerHTML = renderJdChecklistHtml(options.checklist);
      } else {
        extra.innerHTML =
          '<div class="ai-jd-check-wrap"><p class="form-hint">模型未返回可解析的 <code>jdcheck</code> JSON 清单时，请根据上文 Markdown 自行整理；仍可将要点复制到「投递备注」。</p></div>';
      }
    }
    openModal('modal-ai-result');
  }

  function renderAiQuickSection(item) {
    const id = item.id;
    return (
      '<div class="detail-section ai-quick-section">' +
      '<div class="detail-section-title">AI 助手</div>' +
      '<p class="form-hint" style="margin-bottom:12px">蓝色按钮请求<strong>本页同源</strong> <code>/api/chat</code>，由小后端代转上游模型（浏览器<strong>不含</strong> API Key）。请先 <code>cd proxy && npm start</code> 用 <code>http://127.0.0.1:8780/</code> 打开看板。灰色为仅复制提示词。</p>' +
      '<div class="ai-quick-actions ai-quick-stack">' +
      '<button type="button" class="btn-primary-modal ai-api-btn" data-app-id="' +
      id +
      '" data-ai-kind="research">AI · 公司/岗位调研</button>' +
      '<button type="button" class="btn-primary-modal ai-api-btn" data-app-id="' +
      id +
      '" data-ai-kind="interview">AI · 面试准备</button>' +
      '<button type="button" class="btn-primary-modal ai-api-btn" data-app-id="' +
      id +
      '" data-ai-kind="jd">AI · JD 要点与匹配自检</button>' +
      '</div>' +
      '<div class="detail-section-title" style="margin-top:18px;margin-bottom:8px;font-size:11px">仅复制提示词（外用）</div>' +
      '<div class="ai-quick-actions">' +
      '<button type="button" class="btn-secondary-modal ai-prompt-btn" data-app-id="' +
      id +
      '" data-ai-kind="research">复制 · 调研</button>' +
      '<button type="button" class="btn-secondary-modal ai-prompt-btn" data-app-id="' +
      id +
      '" data-ai-kind="interview">复制 · 面试</button>' +
      '<button type="button" class="btn-secondary-modal ai-prompt-btn" data-app-id="' +
      id +
      '" data-ai-kind="jd">复制 · JD 自检</button>' +
      '</div></div>'
    );
  }

  /** 仅允许 http(s)，补全协议；屏蔽 javascript:/data: */
  function safeHref(raw) {
    let u = String(raw || '').trim();
    if (!u) return '';
    const lower = u.toLowerCase();
    if (lower.indexOf('javascript:') === 0 || lower.indexOf('data:') === 0) return '';
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u.replace(/^\/+/, '');
    try {
      const parsed = new URL(u);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
      return parsed.href;
    } catch {
      return '';
    }
  }

  function deepClone(o) {
    return JSON.parse(JSON.stringify(o));
  }

  function flattenApps() {
    return [...DATA.internet, ...DATA.manufacturing, ...DATA.stateowned];
  }

  function maxAppId() {
    const ids = flattenApps().map((a) => a.id);
    return ids.length ? Math.max(...ids) : 0;
  }

  function hydrateFromSeed(seed) {
    DATA = deepClone(seed);
    COMPANIES = [];
    const map = new Map();
    let cid = 1;
    for (const sec of ['internet', 'manufacturing', 'stateowned']) {
      for (const app of DATA[sec]) {
        const nk = normalizeName(app.company);
        if (!map.has(nk)) {
          map.set(nk, cid);
          COMPANIES.push({
            id: cid++,
            sector: sec,
            name: app.company,
            keywords: app.profile?.keywords || '',
            notes: app.profile?.notes || '',
            links: app.profile?.links || [],
          });
        }
        app.companyId = map.get(nk);
      }
    }
    nextCompanyId = cid;
    nextAppId = maxAppId() + 1;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  function saveState() {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        v: 2,
        applications: DATA,
        companies: COMPANIES,
        nextAppId,
        nextCompanyId,
      })
    );
  }

  function getCompany(id) {
    return COMPANIES.find((c) => c.id === id);
  }

  function buildProfileFromCompany(co) {
    return {
      industry: industryLabel(co.sector),
      links: deepClone(co.links || []),
      keywords: co.keywords || '',
      notes: co.notes || '',
    };
  }

  function syncCompanyToApplications(companyId) {
    const co = getCompany(companyId);
    if (!co) return;
    const profile = buildProfileFromCompany(co);
    ['internet', 'manufacturing', 'stateowned'].forEach(function (sec) {
      DATA[sec].forEach(function (app) {
        if (app.companyId === companyId) app.profile = deepClone(profile);
      });
    });
  }

  function companyIdHasApplications(cid) {
    return flattenApps().some(function (a) {
      return a.companyId === cid;
    });
  }

  function profileLinkRowHTML(title, url) {
    const href = safeHref(url);
    const hrefAttr = escAttr(href || '#');
    return (
      '<div class="profile-link-row">' +
      '<label class="form-label">链接说明</label>' +
      '<input type="text" class="form-input pf-link-title" value="' +
      escAttr(title) +
      '" placeholder="如：校招官网、公众号文章" />' +
      '<label class="form-label">网址</label>' +
      '<div class="profile-link-url-row">' +
      '<input type="text" class="form-input pf-link-url" value="' +
      escAttr(url) +
      '" placeholder="https:// 或域名" />' +
      '<a class="pf-link-visit' +
      (href ? '' : ' pf-link-visit-disabled') +
      '" href="' +
      hrefAttr +
      '" target="_blank" rel="noopener noreferrer"' +
      (href ? '' : ' aria-disabled="true"') +
      '>打开</a>' +
      '<button type="button" class="btn-secondary-modal pf-link-remove">删除</button>' +
      '</div></div>'
    );
  }

  function appendProfileLinkRow(contentEl) {
    const list = contentEl.querySelector('#pf-links');
    if (!list) return;
    list.insertAdjacentHTML('beforeend', profileLinkRowHTML('', ''));
  }

  function saveCompanyProfileFromDom(contentEl, companyId) {
    const co = getCompany(companyId);
    if (!co) return;
    const kwEl = contentEl.querySelector('#pf-keywords');
    const notesEl = contentEl.querySelector('#pf-notes');
    co.keywords = kwEl ? kwEl.value.trim() : '';
    co.notes = notesEl ? notesEl.value : '';
    const links = [];
    contentEl.querySelectorAll('.profile-link-row').forEach(function (row) {
      const titleIn = row.querySelector('.pf-link-title');
      const urlIn = row.querySelector('.pf-link-url');
      const title = titleIn ? titleIn.value.trim() : '';
      const url = urlIn ? urlIn.value.trim() : '';
      if (url) links.push({ title: title || url, url: url });
    });
    co.links = links;
    syncCompanyToApplications(companyId);
    saveState();
    renderPanel();
  }

  function findCompanyByNormalizedName(name) {
    const n = normalizeName(name);
    return COMPANIES.find((c) => normalizeName(c.name) === n);
  }

  function industryLabel(sec) {
    return SECTION_LABELS[sec] || sec;
  }

  function migrateApplicationsInPlace() {
    ['internet', 'manufacturing', 'stateowned'].forEach(function (sec) {
      DATA[sec].forEach(function (app) {
        if (typeof app.applicationNotes !== 'string') app.applicationNotes = '';
        if (!Array.isArray(app.timeline) || app.timeline.length === 0) {
          app.timeline = [
            {
              type: 'delivery',
              label: '已投递',
              detail: app.date ? String(app.date) + '  已记录' : '已记录',
            },
          ];
        } else {
          app.timeline.forEach(function (t) {
            t.type = normalizeTimelineTypeKey(t.type);
          });
        }
      });
    });
  }

  function initData() {
    const saved = loadState();
    if (saved && saved.v === 2 && saved.applications && saved.companies) {
      DATA = saved.applications;
      COMPANIES = saved.companies;
      nextAppId = saved.nextAppId || maxAppId() + 1;
      nextCompanyId = saved.nextCompanyId || 1;
    } else {
      hydrateFromSeed(getSeed());
      saveState();
    }
    migrateApplicationsInPlace();
  }

  function refreshTimelineOverviewIfActive() {
    if (mainView === 'timeline') renderTimelineOverview();
  }

  function enterTimelineOverview() {
    mainView = 'timeline';
    const mainEl = document.getElementById('main');
    if (mainEl) mainEl.classList.add('view-timeline');
    const wrap = document.getElementById('card-grid-wrap');
    const tl = document.getElementById('main-timeline');
    const navTl = document.getElementById('nav-timeline-overview');
    document.querySelectorAll('.sidebar-nav-item[data-section]').forEach(function (n) {
      n.classList.remove('active');
    });
    if (wrap) wrap.classList.add('is-hidden');
    if (tl) tl.classList.remove('is-hidden');
    if (navTl) navTl.classList.add('active');
    renderTimelineOverview();
  }

  function enterBoardView() {
    mainView = 'board';
    const mainEl = document.getElementById('main');
    if (mainEl) mainEl.classList.remove('view-timeline');
    const wrap = document.getElementById('card-grid-wrap');
    const tl = document.getElementById('main-timeline');
    const navTl = document.getElementById('nav-timeline-overview');
    if (wrap) wrap.classList.remove('is-hidden');
    if (tl) tl.classList.add('is-hidden');
    if (navTl) navTl.classList.remove('active');
    document.querySelectorAll('.sidebar-nav-item[data-section]').forEach(function (n) {
      n.classList.remove('active');
    });
    const secNav = document.querySelector('.sidebar-nav-item[data-section="' + currentSection + '"]');
    if (secNav) secNav.classList.add('active');
    renderCards(currentSection, currentTab);
  }

  function shortenOverviewText(s, max) {
    const t = String(s || '');
    if (t.length <= max) return t;
    return t.slice(0, Math.max(0, max - 1)) + '…';
  }

  function filterApplicationsBySearchQuery(items) {
    if (!searchQuery) return items;
    const q = searchQuery;
    return items.filter(function (i) {
      const fn = i.resumeFileMeta && i.resumeFileMeta.name ? normalizeName(i.resumeFileMeta.name) : '';
      return (
        normalizeName(i.company).includes(q) ||
        normalizeName(i.job).includes(q) ||
        (i.resume && normalizeName(i.resume).includes(q)) ||
        (fn && fn.includes(q))
      );
    });
  }

  function timelineOverviewCardHtml(app) {
    const st = STAGES[app.stage] || STAGES.applied;
    const tl = Array.isArray(app.timeline) && app.timeline.length ? app.timeline : [];
    const last = tl.length ? tl[tl.length - 1] : null;
    const lastTxt = last
      ? esc(last.label) + (last.detail ? ' · ' + esc(shortenOverviewText(last.detail, 56)) : '')
      : '—';
    const stepsHtml =
      tl.length === 0
        ? '<span class="tl-mini-empty">暂无节点</span>'
        : tl
            .map(function (node, ii) {
              const ty = normalizeTimelineTypeKey(node.type);
              const tag =
                ty === 'delivery' ? '投' : ty === 'assessment' ? '测' : ty === 'final' ? '终' : '面';
              const cap = shortenOverviewText(node.label, 8);
              const tip = escAttr(String(node.label || '') + (node.detail ? ' — ' + node.detail : ''));
              return (
                '<div class="tl-mini-step ' +
                esc(ty) +
                '" title="' +
                tip +
                '"><span class="tl-mini-dot"></span>' +
                '<span class="tl-mini-tag">' +
                esc(tag) +
                '</span>' +
                '<span class="tl-mini-cap">' +
                esc(cap) +
                '</span></div>' +
                (ii < tl.length - 1 ? '<span class="tl-mini-join" aria-hidden="true">·</span>' : '')
              );
            })
            .join('');
    const activeCls = app.id === activeCardId ? ' active' : '';
    return (
      '<article class="tl-overview-card' +
      activeCls +
      '" data-app-id="' +
      app.id +
      '" tabindex="0" role="button" title="打开投递详情（编辑时间线）">' +
      '<div class="tl-overview-card-top">' +
      '<div class="tl-overview-title-block">' +
      '<div class="tl-overview-co">' +
      esc(app.company) +
      '</div>' +
      '<div class="tl-overview-job">' +
      esc(app.job) +
      '</div></div>' +
      '<span class="badge ' +
      st.cls +
      '">' +
      esc(st.label) +
      '</span></div>' +
      '<div class="tl-mini-track" aria-hidden="true">' +
      stepsHtml +
      '</div>' +
      '<div class="tl-overview-foot"><span class="tl-overview-foot-label">最新</span> ' +
      lastTxt +
      '<span class="tl-overview-foot-sep">·</span>投递日 ' +
      esc(app.date || '—') +
      '</div></article>'
    );
  }

  /** 时间线总览：三赛道分组；顶栏搜索跨赛道；公司 Tab 在此视图隐藏 */
  function renderTimelineOverview() {
    const root = document.getElementById('timeline-overview-root');
    const sub = document.getElementById('timeline-overview-sub');
    if (!root) return;

    const allCount = SECTION_ORDER.reduce(function (acc, sec) {
      return acc + DATA[sec].length;
    }, 0);

    if (sub) {
      if (searchQuery) {
        sub.textContent =
          '已启用顶栏搜索，以下为各赛道匹配结果（全库共 ' +
          allCount +
          ' 条投递）。点击卡片打开右侧详情。';
      } else {
        sub.textContent =
          '以下为互联网、制造业、国企三条赛道的投递时间线（共 ' +
          allCount +
          ' 条）。点击卡片打开右侧编辑时间线；点左侧赛道可滚动到对应分组。';
      }
    }

    const blocks = [];
    let matchedInSearch = 0;
    SECTION_ORDER.forEach(function (sec) {
      let items = DATA[sec].slice();
      items = filterApplicationsBySearchQuery(items);
      items.sort(function (a, b) {
        return String(b.date || '').localeCompare(String(a.date || ''));
      });
      matchedInSearch += items.length;
      const secLabel = SECTION_LABELS[sec];
      const head =
        '<section class="tl-overview-sector" id="tl-sector-' +
        sec +
        '" aria-labelledby="tl-sector-title-' +
        sec +
        '">' +
        '<h3 class="tl-overview-sector-h3" id="tl-sector-title-' +
        sec +
        '">' +
        esc(secLabel) +
        ' <span class="tl-overview-sector-count">' +
        items.length +
        '</span></h3>';

      if (!items.length) {
        blocks.push(
          head +
            '<p class="form-hint tl-overview-sector-empty">' +
            (searchQuery ? '当前搜索下本赛道无匹配投递。' : '本赛道暂无投递。') +
            '</p></section>'
        );
        return;
      }
      blocks.push(
        head +
          '<div class="tl-overview-sector-cards">' +
          items.map(timelineOverviewCardHtml).join('') +
          '</div></section>'
      );
    });

    if (searchQuery && matchedInSearch === 0) {
      root.innerHTML = '<p class="form-hint timeline-overview-empty">当前搜索下暂无匹配投递。</p>';
      return;
    }
    root.innerHTML = blocks.join('');
  }

  function switchSection(section, el) {
    currentSection = section;
    currentTab = 'all';
    activeCardId = null;
    panelMode = 'detail';
    closePanel(true);

    const navTl = document.getElementById('nav-timeline-overview');
    document.querySelectorAll('.sidebar-nav-item[data-section]').forEach((n) => n.classList.remove('active'));
    if (mainView === 'timeline') {
      if (navTl) navTl.classList.add('active');
    } else {
      if (navTl) navTl.classList.remove('active');
      el.classList.add('active');
    }

    document.getElementById('hero-label').textContent = SECTION_LABELS[section];
    renderStats(section);
    if (mainView === 'board') {
      renderTabs(section);
      renderCards(section, currentTab);
    } else {
      renderTimelineOverview();
      window.requestAnimationFrame(function () {
        const anchor = document.getElementById('tl-sector-' + section);
        if (anchor) anchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }

  function renderStats(section) {
    const items = DATA[section];
    const total = items.length;
    const interviews = items.filter((i) => ['interview1', 'interview2'].includes(i.stage)).length;
    const oc = items.filter((i) => i.stage === 'oc').length;
    document.getElementById('stat-total').textContent = total;
    document.getElementById('stat-interview').textContent = interviews;
    document.getElementById('stat-oc').textContent = oc;
    ['internet', 'manufacturing', 'stateowned'].forEach((k) => {
      document.getElementById('badge-' + k).textContent = DATA[k].length;
    });
  }

  function companyNamesInSection(section) {
    const fromApps = [...new Set(DATA[section].map((i) => i.company))];
    const orphan = COMPANIES.filter(
      (c) => c.sector === section && !DATA[section].some((a) => a.companyId === c.id)
    ).map((c) => c.name);
    return [...new Set([...fromApps, ...orphan])];
  }

  function renderTabs(section) {
    const bar = document.getElementById('tabs-bar');
    const items = DATA[section];
    const companies = companyNamesInSection(section);

    bar.innerHTML = '';
    bar.appendChild(makeChip('全部', items.length, 'all'));
    companies.forEach((c) => {
      const count = items.filter((i) => i.company === c).length;
      bar.appendChild(makeChip(c, count, c));
    });
  }

  function makeChip(label, count, tabId) {
    const el = document.createElement('div');
    el.className = 'tab-chip' + (tabId === currentTab ? ' active' : '');
    el.innerHTML = esc(label) + ' <span class="count">' + count + '</span>';
    el.onclick = () => {
      currentTab = tabId;
      document.querySelectorAll('.tab-chip').forEach((c) => c.classList.remove('active'));
      el.classList.add('active');
      if (mainView === 'board') {
        renderCards(currentSection, currentTab);
      } else {
        renderTimelineOverview();
      }
    };
    return el;
  }

  function renderCards(section, tab) {
    const grid = document.getElementById('card-grid');
    let items = DATA[section];
    if (tab !== 'all') items = items.filter((i) => i.company === tab);

    if (searchQuery) {
      const q = searchQuery;
      items = items.filter(function (i) {
        const fn = i.resumeFileMeta && i.resumeFileMeta.name ? normalizeName(i.resumeFileMeta.name) : '';
        return (
          normalizeName(i.company).includes(q) ||
          normalizeName(i.job).includes(q) ||
          (fn && fn.includes(q))
        );
      });
    }

    grid.innerHTML = '';
    if (items.length === 0) {
      grid.innerHTML =
        '<div class="empty-state">' +
        '<svg class="empty-icon" viewBox="0 0 44 44" fill="none" stroke="currentColor" stroke-width="1.5">' +
        '<rect x="6" y="10" width="32" height="28" rx="3"/>' +
        '<line x1="13" y1="18" x2="31" y2="18"/>' +
        '<line x1="13" y1="24" x2="24" y2="24"/>' +
        '</svg>' +
        '<div class="empty-title">暂无投递记录</div>' +
        '<div class="empty-desc">本分区没有匹配项，试试清空搜索或点击「新建投递」。</div>' +
        '</div>';
      return;
    }

    items.forEach((item, idx) => {
      const s = STAGES[item.stage] || STAGES.applied;
      const card = document.createElement('div');
      card.className = 'app-card' + (item.id === activeCardId ? ' active' : '');
      card.style.animationDelay = idx * 40 + 'ms';
      card.innerHTML =
        '<div class="card-company">' +
        esc(item.company) +
        '</div>' +
        '<div class="card-job">' +
        esc(item.job) +
        '</div>' +
        '<div class="card-meta">' +
        '<span class="badge ' +
        s.cls +
        '">' +
        esc(s.label) +
        '</span>' +
        '<span class="card-date">' +
        esc(item.date) +
        '</span>' +
        '</div>' +
        '<div class="card-footer">' +
        '<span class="card-resume">' +
        (item.resumeFileMeta && item.resumeFileMeta.name
          ? '📎 ' + esc(item.resumeFileMeta.name)
          : item.resume
            ? '📄 ' + esc(item.resume)
            : '') +
        '</span>' +
        '<span class="card-time">活跃 ' +
        esc(item.lastActive) +
        '</span>' +
        '</div>';
      card.onclick = () => openPanel(item.id, 'detail');
      grid.appendChild(card);
    });
  }

  function refreshBoardOrTimeline() {
    if (mainView === 'board') renderCards(currentSection, currentTab);
    else renderTimelineOverview();
  }

  function openPanel(id, mode) {
    activeCardId = id;
    panelMode = mode || 'detail';
    document.getElementById('app').classList.add('panel-open');
    refreshBoardOrTimeline();
    renderPanel();
  }

  function closePanel(silent) {
    activeCardId = null;
    document.getElementById('app').classList.remove('panel-open');
    if (!silent) refreshBoardOrTimeline();
  }

  function togglePanelMode() {
    panelMode = panelMode === 'detail' ? 'profile' : 'detail';
    renderPanel();
  }

  function getActiveItem() {
    return flattenApps().find((i) => i.id === activeCardId);
  }

  function renderPanel() {
    const item = getActiveItem();
    if (!item) return;
    const modeLabel = panelMode === 'detail' ? '投递详情' : COPY.companySheet;
    const switchLabel =
      panelMode === 'detail' ? COPY.companySheet + ' →' : '← 投递详情';
    document.getElementById('panel-mode-label').textContent = modeLabel;
    document.getElementById('panel-switch-btn').textContent = switchLabel;

    const content = document.getElementById('panel-content');
    if (panelMode === 'detail') renderDetailContent(content, item);
    else renderProfileContent(content, item);
  }

  function renderResumeAttachmentSection(item) {
    const id = item.id;
    const meta = item.resumeFileMeta;
    const hasFile = meta && meta.name;

    if (hasFile) {
      return (
        '<div class="detail-section resume-attach-section">' +
        '<div class="detail-section-title">简历附件</div>' +
        '<div class="resume-file-card">' +
        '<div class="resume-file-row-top">' +
        '<span class="resume-file-emoji" aria-hidden="true">📎</span>' +
        '<div class="resume-file-text">' +
        '<div class="resume-file-name-line">' +
        esc(meta.name) +
        '</div>' +
        '<div class="resume-file-sub">' +
        formatFileSize(meta.size) +
        '</div></div></div>' +
        '<div class="resume-file-actions">' +
        '<button type="button" class="btn-secondary-modal resume-download-btn" data-app-id="' +
        id +
        '">下载</button>' +
        '<button type="button" class="btn-secondary-modal resume-delete-btn" data-app-id="' +
        id +
        '">删除</button>' +
        '<label class="btn-ghost resume-reupload-label">' +
        '重新上传' +
        '<input type="file" class="resume-file-input visually-hidden-resume-input" data-app-id="' +
        id +
        '" accept="' +
        RESUME_ACCEPT +
        '" />' +
        '</label>' +
        '</div></div>' +
        '<p class="form-hint" style="margin-top:10px">文件保存在本机浏览器（IndexedDB）；清除站点数据或换设备会丢失。</p>' +
        '<div class="detail-section-title" style="margin-top:16px;margin-bottom:6px">版本说明（可选）</div>' +
        '<input type="text" class="form-input resume-label-input" data-app-id="' +
        id +
        '" value="' +
        escAttr(item.resume || '') +
        '" placeholder="补充说明，如：实习版、含项目页" />' +
        '</div>'
      );
    }

    return (
      '<div class="detail-section resume-attach-section">' +
      '<div class="detail-section-title">简历附件</div>' +
      '<label class="btn-primary-modal resume-pick-label">' +
      '上传简历文件' +
      '<input type="file" class="resume-file-input visually-hidden-resume-input" data-app-id="' +
      id +
      '" accept="' +
      RESUME_ACCEPT +
      '" />' +
      '</label>' +
      '<p class="form-hint" style="margin-top:10px">支持 PDF、Word；单文件不超过 ' +
      MAX_RESUME_MB +
      'MB。保存在本机 IndexedDB。</p>' +
      '<div class="detail-section-title" style="margin-top:16px;margin-bottom:6px">版本说明（可选）</div>' +
      '<input type="text" class="form-input resume-label-input" data-app-id="' +
      id +
      '" value="' +
      escAttr(item.resume || '') +
      '" placeholder="尚无附件时可用文字标识当前简历版本" />' +
      '</div>'
    );
  }

  function handleResumeUpload(appId, file) {
    if (file.size > MAX_RESUME_BYTES) {
      alert('文件过大，请上传不超过 ' + MAX_RESUME_MB + 'MB 的文件。');
      return Promise.resolve();
    }
    return idbPutResume(appId, file)
      .then(function () {
        const app = findApplicationById(appId);
        if (!app) return;
        app.resumeFileMeta = {
          name: file.name,
          size: file.size,
          mimeType: file.type || 'application/octet-stream',
        };
        saveState();
        renderPanel();
        refreshBoardOrTimeline();
      })
      .catch(function (err) {
        console.error(err);
        alert('保存文件失败，请重试或换较小文件。');
      });
  }

  function handleResumeDownload(appId) {
    const app = findApplicationById(appId);
    if (!app || !app.resumeFileMeta) return;
    idbGetResume(appId)
      .then(function (blob) {
        if (!blob) {
          alert('未找到文件数据，可能已被清理。请重新上传。');
          app.resumeFileMeta = null;
          saveState();
          renderPanel();
          refreshBoardOrTimeline();
          return;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = app.resumeFileMeta.name || 'resume';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () {
          URL.revokeObjectURL(url);
        }, 3000);
      })
      .catch(function () {
        alert('读取文件失败。');
      });
  }

  function handleResumeDelete(appId) {
    const app = findApplicationById(appId);
    return idbDeleteResume(appId)
      .catch(function () {})
      .then(function () {
        if (app) app.resumeFileMeta = null;
        saveState();
        renderPanel();
        refreshBoardOrTimeline();
      });
  }

  function readTimelineFromEditorDom(editorEl) {
    const out = [];
    if (!editorEl) return out;
    editorEl.querySelectorAll('.timeline-edit-row').forEach(function (row) {
      const sel = row.querySelector('.timeline-edit-type');
      const lab = row.querySelector('.timeline-edit-label');
      const det = row.querySelector('.timeline-edit-detail');
      const type = normalizeTimelineTypeKey(sel && sel.value);
      const label = (lab && lab.value.trim()) || '未命名';
      const detail = det && det.value.trim() ? det.value.trim() : '';
      out.push({ type: type, label: label, detail: detail });
    });
    return out;
  }

  function timelineEditRowHTML(appId, t) {
    const type = normalizeTimelineTypeKey(t.type);
    const label = escAttr(t.label || '');
    const detail = escAttr(t.detail || '');
    return (
      '<div class="timeline-edit-row" data-app-id="' +
      appId +
      '">' +
      '<div class="timeline-edit-grid">' +
      '<div class="timeline-edit-field">' +
      '<label class="form-label">类型</label>' +
      '<select class="form-select timeline-edit-type">' +
      '<option value="delivery"' +
      (type === 'delivery' ? ' selected' : '') +
      '>投递</option>' +
      '<option value="assessment"' +
      (type === 'assessment' ? ' selected' : '') +
      '>测评</option>' +
      '<option value="interview"' +
      (type === 'interview' ? ' selected' : '') +
      '>面试</option>' +
      '<option value="final"' +
      (type === 'final' ? ' selected' : '') +
      '>最终状态</option>' +
      '</select></div>' +
      '<div class="timeline-edit-field">' +
      '<label class="form-label">标题</label>' +
      '<input type="text" class="form-input timeline-edit-label" value="' +
      label +
      '" placeholder="如：一面、二面、HR面、加面、交叉面、GM面…" />' +
      '</div>' +
      '<div class="timeline-edit-field timeline-edit-field-wide">' +
      '<label class="form-label">说明</label>' +
      '<input type="text" class="form-input timeline-edit-detail" value="' +
      detail +
      '" placeholder="日期、形式、结果等" />' +
      '</div>' +
      '<div class="timeline-edit-field timeline-edit-actions-cell">' +
      '<label class="form-label">&nbsp;</label>' +
      '<button type="button" class="btn-ghost timeline-edit-remove" data-app-id="' +
      appId +
      '">删除</button>' +
      '</div></div></div>'
    );
  }

  function renderTimelineEditorHTML(item) {
    const id = item.id;
    const rows =
      Array.isArray(item.timeline) && item.timeline.length
        ? item.timeline
        : [{ type: 'delivery', label: '已投递', detail: (item.date || '') + '  已记录' }];
    let inner = '';
    rows.forEach(function (t) {
      inner += timelineEditRowHTML(id, t);
    });
    return (
      '<div class="detail-section timeline-edit-section">' +
      '<div class="detail-section-title">时间线</div>' +
      '<p class="form-hint" style="margin-bottom:10px">自上而下记进程。<strong>面试</strong>轮次因公司而异，标题可按实际写（一面、二面、三面、HR面、交叉面、GM面等）；笔试/性格测评选<strong>测评</strong>；OC、拒信、录用沟通等选<strong>最终状态</strong>。改完点<strong>保存时间线</strong>写入本地。</p>' +
      '<div id="timeline-editor" data-app-id="' +
      id +
      '">' +
      inner +
      '</div>' +
      '<div class="timeline-edit-toolbar">' +
      '<button type="button" class="btn-ghost timeline-add-btn" data-app-id="' +
      id +
      '">＋ 添加节点</button>' +
      '<button type="button" class="btn-primary-modal timeline-save-btn" data-app-id="' +
      id +
      '">保存时间线</button>' +
      '</div></div>'
    );
  }

  function renderDetailContent(el, item) {
    const s = STAGES[item.stage] || STAGES.applied;

    el.innerHTML =
      '<div class="detail-section">' +
      '<div class="detail-company">' +
      esc(item.company) +
      '</div>' +
      '<div class="detail-job">' +
      esc(item.job) +
      '</div>' +
      '<div class="detail-meta-row">' +
      '<span class="badge ' +
      s.cls +
      '">' +
      esc(s.label) +
      '</span>' +
      '<div class="detail-meta-item"><div class="detail-meta-label">投递日期</div><div class="detail-meta-value">' +
      esc(item.date) +
      '</div></div>' +
      '<div class="detail-meta-item"><div class="detail-meta-label">最近活动</div><div class="detail-meta-value">' +
      esc(item.lastActive) +
      '</div></div>' +
      '</div></div>' +
      renderResumeAttachmentSection(item) +
      renderTimelineEditorHTML(item) +
      '<div class="detail-section">' +
      '<div class="detail-section-title">投递备注</div>' +
      '<p class="form-hint" style="margin-bottom:8px">仅本条投递，与公司主档备注区分；失焦自动保存。可将 JD 自检等摘要记在此处。</p>' +
      '<textarea id="app-detail-notes" class="form-textarea app-detail-notes-input" data-app-id="' +
      item.id +
      '" placeholder="面试备忘、JD 要点、内推人等"></textarea>' +
      '</div>' +
      renderAiQuickSection(item) +
      '';
    const dn = el.querySelector('#app-detail-notes');
    if (dn) dn.value = item.applicationNotes || '';
  }

  function renderProfileContent(el, item) {
    const co = item.companyId != null ? getCompany(item.companyId) : null;
    if (!co) {
      el.dataset.companyId = '';
      el.innerHTML =
        '<div class="detail-section"><div class="detail-company">' +
        esc(item.company) +
        '</div><p class="form-hint" style="margin-top:12px">暂无独立公司记录。请通过侧栏「' +
        esc(COPY.newCompany) +
        '」添加后，再新建投递进行关联。</p></div>';
      return;
    }

    el.dataset.companyId = String(co.id);
    const industry = industryLabel(co.sector);
    const linksHtml = (co.links || [])
      .map(function (l) {
        return profileLinkRowHTML(l.title || '', l.url || '');
      })
      .join('');

    const hasApplications = companyIdHasApplications(co.id);

    el.innerHTML =
      '<div class="detail-section">' +
      '<div class="detail-company">' +
      esc(item.company) +
      '</div>' +
      '<div style="display:flex;align-items:center;gap:8px;margin-top:8px;margin-bottom:8px">' +
      '<span class="tab-chip active" style="cursor:default;height:24px;font-size:11px">' +
      esc(industry) +
      '</span></div>' +
      '<p class="form-hint">以下信息对该公司的<strong>所有岗位投递</strong>共享；修改后请点击「保存」。</p>' +
      '</div>' +
      '<div class="detail-section">' +
      '<label class="form-label" for="pf-keywords">意向岗位关键词（可选）</label>' +
      '<input id="pf-keywords" class="form-input" type="text" value="' +
      escAttr(co.keywords || '') +
      '" placeholder="如：后端、推荐、客户端" />' +
      '</div>' +
      '<div class="detail-section">' +
      '<div class="detail-section-title">招聘官网与相关链接</div>' +
      '<p class="form-hint" style="margin-bottom:10px">「打开」在新标签页访问；可只填域名，会自动补上 https://。</p>' +
      '<div id="pf-links">' +
      linksHtml +
      '</div>' +
      '<button type="button" class="btn-ghost" id="pf-add-link" style="margin-top:10px;color:var(--notion-blue)">＋ 添加一条链接</button>' +
      '</div>' +
      '<div class="detail-section">' +
      '<label class="form-label" for="pf-notes">备注</label>' +
      '<textarea id="pf-notes" class="form-textarea" placeholder="面试风格、内推、备忘等"></textarea>' +
      '</div>' +
      '<div class="detail-section profile-save-row">' +
      '<button type="button" class="btn-primary-modal" id="pf-save">保存以上信息</button>' +
      '</div>' +
      '<div class="detail-section">' +
      '<div class="detail-section-title">危险操作</div>' +
      (hasApplications
        ? '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap"><button type="button" class="btn-danger-disabled" disabled>删除该公司</button><span style="font-size:12px;color:var(--text-tertiary)">该公司下仍有投递记录时不能删除（避免误删进度）</span></div>'
        : '<button type="button" class="btn-ghost" style="color:var(--danger)">删除该公司（演示，暂无逻辑）</button>') +
      '</div>';

    const notesEl = el.querySelector('#pf-notes');
    if (notesEl) notesEl.value = co.notes || '';
  }

  /* ─── Modals ─── */
  function openModal(id) {
    const o = document.getElementById(id);
    if (o) o.classList.add('open');
  }
  function closeModal(id) {
    const o = document.getElementById(id);
    if (o) o.classList.remove('open');
  }

  function openModalCompany() {
    document.getElementById('co-sector').value = currentSection;
    document.getElementById('co-name').value = '';
    document.getElementById('co-keywords').value = '';
    document.getElementById('co-notes').value = '';
    openModal('modal-company');
  }

  function submitCompany() {
    const sector = document.getElementById('co-sector').value;
    const name = document.getElementById('co-name').value.trim();
    const keywords = document.getElementById('co-keywords').value.trim();
    const notes = document.getElementById('co-notes').value.trim();
    if (!name) {
      alert('请填写公司名称');
      return;
    }
    const dup = findCompanyByNormalizedName(name);
    if (dup) {
      alert('已存在同名公司（名称全局唯一），请换一个名称或直接使用已有公司。');
      return;
    }
    COMPANIES.push({
      id: nextCompanyId++,
      sector,
      name,
      keywords,
      notes,
      links: [],
    });
    saveState();
    closeModal('modal-company');
    if (sector === currentSection) {
      renderTabs(currentSection);
    }
    if (mainView === 'board' && sector === currentSection) {
      renderCards(currentSection, currentTab);
    } else if (mainView === 'timeline') {
      renderTimelineOverview();
    }
    renderStats(currentSection);
  }

  function openModalApplication() {
    const sel = document.getElementById('app-company');
    sel.innerHTML = '<option value="">— 选择已有公司 —</option>';
    COMPANIES.filter((c) => c.sector === currentSection).forEach((c) => {
      const opt = document.createElement('option');
      opt.value = String(c.id);
      opt.textContent = c.name;
      sel.appendChild(opt);
    });
    const stageSel = document.getElementById('app-stage');
    stageSel.innerHTML = '';
    STAGE_KEYS.forEach(function (key) {
      const opt = document.createElement('option');
      opt.value = key;
      opt.textContent = STAGES[key].label;
      stageSel.appendChild(opt);
    });
    document.getElementById('app-company-new').value = '';
    document.getElementById('app-job').value = '';
    document.getElementById('app-date').value = new Date().toISOString().slice(0, 10);
    stageSel.value = 'applied';
    document.getElementById('app-resume').value = '';
    openModal('modal-application');
  }

  function submitApplication() {
    const sel = document.getElementById('app-company').value;
    const nameNew = document.getElementById('app-company-new').value.trim();
    const job = document.getElementById('app-job').value.trim();
    const date = document.getElementById('app-date').value;
    const stage = document.getElementById('app-stage').value;
    const resume = document.getElementById('app-resume').value.trim();

    if (!job || !date) {
      alert('请填写岗位名称与投递日期');
      return;
    }

    let co = null;
    if (sel) {
      co = getCompany(Number(sel));
      if (!co) {
        alert('所选公司不存在，请重新打开表单重试');
        return;
      }
    } else if (nameNew) {
      co = findCompanyByNormalizedName(nameNew);
      if (co) {
        if (co.sector !== currentSection) {
          alert('该公司已在「' + SECTION_LABELS[co.sector] + '」赛道，请到对应分区添加投递。');
          return;
        }
      } else {
        co = {
          id: nextCompanyId++,
          sector: currentSection,
          name: nameNew,
          keywords: '',
          notes: '',
          links: [],
        };
        COMPANIES.push(co);
      }
    } else {
      alert('请选择已有公司或填写新公司全称');
      return;
    }

    if (!co) {
      alert('无法解析公司信息');
      return;
    }

    const app = {
      id: nextAppId++,
      companyId: co.id,
      company: co.name,
      job,
      stage,
      date,
      lastActive: '刚刚',
      resume,
      timeline: [{ type: 'delivery', label: '已投递', detail: date + '  已记录' }],
      profile: buildProfileFromCompany(co),
      applicationNotes: '',
    };
    DATA[currentSection].push(app);
    saveState();
    closeModal('modal-application');
    renderStats(currentSection);
    renderTabs(currentSection);
    currentTab = 'all';
    document.querySelectorAll('.tab-chip').forEach((c) => c.classList.remove('active'));
    const first = document.querySelector('.tab-chip');
    if (first) first.classList.add('active');
    if (mainView === 'board') {
      renderCards(currentSection, 'all');
    } else {
      renderTimelineOverview();
    }
  }

  function resetDemoData() {
    if (!confirm('将清空本地数据并恢复为内置演示数据，确定？')) return;
    idbClearAllResumes()
      .catch(function () {})
      .finally(function () {
        localStorage.removeItem(STORAGE_KEY);
        location.reload();
      });
  }

  /* ─── Init ─── */
  initData();

  document.getElementById('btn-new-app-top').onclick = openModalApplication;
  document.getElementById('btn-new-app-side').onclick = openModalApplication;
  document.getElementById('btn-new-company').onclick = openModalCompany;
  document.getElementById('btn-settings').onclick = function () {
    if (confirm('将清空本地数据并恢复为内置演示数据，确定？')) resetDemoData();
  };

  document.getElementById('modal-company').addEventListener('click', function (e) {
    if (e.target === this) closeModal('modal-company');
  });
  document.getElementById('modal-application').addEventListener('click', function (e) {
    if (e.target === this) closeModal('modal-application');
  });
  document.getElementById('modal-ai-result').addEventListener('click', function (e) {
    if (e.target === this) closeModal('modal-ai-result');
    if (e.target.classList.contains('ai-jd-append-btn') && lastJdResultAppId != null) {
      e.preventDefault();
      appendJdSelfcheckToApplicationNotes(lastJdResultAppId);
    }
  });

  document.getElementById('modal-ai-jd').addEventListener('click', function (e) {
    if (e.target === this) closeModal('modal-ai-jd');
  });

  document.getElementById('ai-jd-submit').addEventListener('click', function (e) {
    e.preventDefault();
    submitJdAnalysis();
  });

  document.getElementById('main').addEventListener('click', function (e) {
    const tlCard = e.target.closest('.tl-overview-card');
    if (tlCard && mainView === 'timeline') {
      e.preventDefault();
      openPanel(Number(tlCard.dataset.appId), 'detail');
      return;
    }
    const btn = e.target.closest('[data-home-ai]');
    if (!btn) return;
    const kind = btn.getAttribute('data-home-ai');
    if (kind === 'research' || kind === 'interview' || kind === 'jd') {
      e.preventDefault();
      openHomeAiPicker(kind);
    }
  });

  /* 捕获阶段：内层 .modal 有 stopPropagation，冒泡到不了 overlay，故委托必须走捕获 */
  document.getElementById('modal-ai-pick-app').addEventListener(
    'click',
    function (e) {
      if (e.target === this) {
        cancelHomeAiPick();
        closeModal('modal-ai-pick-app');
        return;
      }
      const row = e.target.closest('.ai-pick-row');
      if (row && this.contains(row)) {
        e.preventDefault();
        runHomeAiAfterPick(Number(row.dataset.appId));
      }
    },
    true
  );

  document.getElementById('ai-pick-filter').addEventListener('input', function () {
    renderAiPickAppList(this.value);
  });

  document.getElementById('btn-timeline-back').addEventListener('click', function (e) {
    e.preventDefault();
    enterBoardView();
  });

  const detailPanel = document.getElementById('detail-panel');
  detailPanel.addEventListener('click', function (e) {
    const content = document.getElementById('panel-content');
    if (!content || panelMode !== 'profile') return;
    const cid = content.dataset.companyId;
    if (!cid) return;
    const companyId = Number(cid);
    if (e.target.classList.contains('pf-link-visit-disabled')) {
      e.preventDefault();
      return;
    }
    if (e.target.id === 'pf-add-link') {
      e.preventDefault();
      appendProfileLinkRow(content);
      return;
    }
    if (e.target.closest('.pf-link-remove')) {
      e.preventDefault();
      const row = e.target.closest('.profile-link-row');
      if (row) row.remove();
      return;
    }
    if (e.target.id === 'pf-save') {
      e.preventDefault();
      saveCompanyProfileFromDom(content, companyId);
    }
  });
  detailPanel.addEventListener('input', function (e) {
    if (!e.target.classList.contains('pf-link-url')) return;
    const content = document.getElementById('panel-content');
    if (!content || !content.contains(e.target)) return;
    const row = e.target.closest('.profile-link-row');
    const a = row && row.querySelector('.pf-link-visit');
    if (!a) return;
    const h = safeHref(e.target.value);
    if (h) {
      a.href = h;
      a.classList.remove('pf-link-visit-disabled');
      a.removeAttribute('aria-disabled');
    } else {
      a.href = '#';
      a.classList.add('pf-link-visit-disabled');
      a.setAttribute('aria-disabled', 'true');
    }
  });

  detailPanel.addEventListener('click', function (e) {
    const content = document.getElementById('panel-content');
    const saveTl = e.target.closest('.timeline-save-btn');
    if (saveTl && panelMode === 'detail') {
      e.preventDefault();
      const appId = Number(saveTl.dataset.appId);
      const app = findApplicationById(appId);
      const ed = content && content.querySelector('#timeline-editor');
      if (!app || !ed) return;
      const next = readTimelineFromEditorDom(ed);
      if (!next.length) {
        showToast('请至少保留一条时间线');
        return;
      }
      app.timeline = next;
      app.lastActive = '刚刚';
      saveState();
      renderPanel();
      refreshBoardOrTimeline();
      showToast('已保存时间线');
      return;
    }
    const addTl = e.target.closest('.timeline-add-btn');
    if (addTl && panelMode === 'detail') {
      e.preventDefault();
      const appId = Number(addTl.dataset.appId);
      const app = findApplicationById(appId);
      const ed = content && content.querySelector('#timeline-editor');
      if (!app || !ed) return;
      app.timeline = readTimelineFromEditorDom(ed);
      app.timeline.push({ type: 'interview', label: '', detail: '' });
      saveState();
      renderPanel();
      refreshTimelineOverviewIfActive();
      return;
    }
    const rmTl = e.target.closest('.timeline-edit-remove');
    if (rmTl && panelMode === 'detail') {
      e.preventDefault();
      const appId = Number(rmTl.dataset.appId);
      const app = findApplicationById(appId);
      const row = rmTl.closest('.timeline-edit-row');
      const ed = content && content.querySelector('#timeline-editor');
      if (!app || !row || !ed) return;
      const cur = readTimelineFromEditorDom(ed);
      const idx = Array.prototype.indexOf.call(ed.querySelectorAll('.timeline-edit-row'), row);
      if (idx < 0) return;
      if (cur.length <= 1) {
        showToast('至少保留一条');
        return;
      }
      cur.splice(idx, 1);
      app.timeline = cur;
      saveState();
      renderPanel();
      refreshTimelineOverviewIfActive();
      return;
    }

    const apiBtn = e.target.closest('.ai-api-btn');
    if (apiBtn && panelMode === 'detail') {
      e.preventDefault();
      const appId = Number(apiBtn.dataset.appId);
      const kind = apiBtn.dataset.aiKind;
      const app = findApplicationById(appId);
      if (!app) return;
      if (kind === 'jd') {
        openJdModal(appId);
        return;
      }
      const prompt = buildAiPrompt(app, kind);
      const labels = { research: '调研', interview: '面试', jd: 'JD 自检' };
      apiBtn.disabled = true;
      showToast('正在请求大模型…');
      callLlm(prompt)
        .then(function (text) {
          showAiResultModal('AI · ' + (labels[kind] || kind), text, {});
        })
        .catch(function (err) {
          alert((err && err.message) || String(err));
        })
        .finally(function () {
          if (apiBtn.parentNode) apiBtn.disabled = false;
        });
      return;
    }
    const aiBtn = e.target.closest('.ai-prompt-btn');
    if (aiBtn && panelMode === 'detail') {
      e.preventDefault();
      const appId = Number(aiBtn.dataset.appId);
      const kind = aiBtn.dataset.aiKind;
      const app = findApplicationById(appId);
      if (!app) return;
      if (kind === 'jd') {
        copyTextToClipboard(buildJdPromptForClipboard(app)).then(function (ok) {
          showToast(
            ok ? '已复制 JD 自检提示词（含占位符），可粘贴到大模型后替换 JD 全文' : '复制失败'
          );
        });
        return;
      }
      const text = buildAiPrompt(app, kind);
      if (!text) return;
      copyTextToClipboard(text).then(function (ok) {
        showToast(
          ok ? '已复制到剪贴板，可粘贴到大模型使用' : '复制失败，请检查浏览器权限或手动全选复制'
        );
      });
      return;
    }
    if (panelMode !== 'detail') return;
    const dl = e.target.closest('.resume-download-btn');
    if (dl) {
      e.preventDefault();
      handleResumeDownload(Number(dl.dataset.appId));
      return;
    }
    const del = e.target.closest('.resume-delete-btn');
    if (del) {
      e.preventDefault();
      if (confirm('确定删除已上传的简历文件？')) {
        handleResumeDelete(Number(del.dataset.appId));
      }
    }
  });

  detailPanel.addEventListener('change', function (e) {
    if (!e.target.classList.contains('resume-file-input')) return;
    if (panelMode !== 'detail') return;
    const appId = Number(e.target.dataset.appId);
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (file) handleResumeUpload(appId, file);
  });

  detailPanel.addEventListener('focusout', function (e) {
    if (panelMode !== 'detail') return;
    if (e.target.classList.contains('resume-label-input')) {
      const app = findApplicationById(Number(e.target.dataset.appId));
      if (!app) return;
      const v = e.target.value.trim();
      if (v === (app.resume || '')) return;
      app.resume = v;
      saveState();
      refreshBoardOrTimeline();
      return;
    }
    if (e.target.classList.contains('app-detail-notes-input')) {
      const app = findApplicationById(Number(e.target.dataset.appId));
      if (!app) return;
      const v = e.target.value;
      if (v === (app.applicationNotes || '')) return;
      app.applicationNotes = v;
      saveState();
    }
  });

  window.switchSection = switchSection;
  window.enterTimelineOverview = enterTimelineOverview;
  window.enterBoardView = enterBoardView;
  window.closePanel = closePanel;
  window.togglePanelMode = togglePanelMode;
  window.openModalCompany = openModalCompany;
  window.openModalApplication = openModalApplication;
  window.submitCompany = submitCompany;
  window.submitApplication = submitApplication;
  window.closeModal = closeModal;
  window.cancelHomeAiPick = cancelHomeAiPick;
  window.copyAiResult = function () {
    const el = document.getElementById('ai-result-body');
    const text =
      lastAiMarkdownRaw !== ''
        ? lastAiMarkdownRaw
        : el
          ? el.innerText || ''
          : '';
    copyTextToClipboard(text).then(function (ok) {
      showToast(ok ? '已复制全文' : '复制失败');
    });
  };

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      closeModal('modal-company');
      closeModal('modal-application');
      closeModal('modal-ai-pick-app');
      cancelHomeAiPick();
      closeModal('modal-ai-jd');
      closeModal('modal-ai-result');
      closePanel();
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
      e.preventDefault();
      document.querySelector('.search-input').focus();
    }
  });

  const searchEl = document.querySelector('.search-input');
  searchEl.addEventListener('input', function () {
    searchQuery = this.value.trim().toLowerCase();
    if (mainView === 'board') {
      renderCards(currentSection, currentTab);
    } else {
      renderTimelineOverview();
    }
  });

  const navTimelineOverview = document.getElementById('nav-timeline-overview');
  if (navTimelineOverview) {
    navTimelineOverview.addEventListener('click', function (e) {
      e.preventDefault();
      enterTimelineOverview();
    });
    navTimelineOverview.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        enterTimelineOverview();
      }
    });
  }

  const activeNav = document.querySelector('.sidebar-nav-item.active');
  switchSection('internet', activeNav);

  document.getElementById('footer-version').innerHTML =
    'v1.19 · AI 经 proxy · <a href="DESIGN.md" style="color:var(--notion-blue)">DESIGN.md</a>';
})();
