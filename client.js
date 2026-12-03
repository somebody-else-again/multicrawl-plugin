// Client half: a sidebar panel where the user types a keyword, picks a
// platform, logs in by QR scan, and sees the collected rows in a table.
window.__ModuleLoader__.load({
  id: '@local/multicrawl',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    // 平台中文标签（fallback；实际列表以 list-platforms 返回为准）
    const PLATFORM_LABELS = {
      bilibili: 'B站', zhihu: '知乎', weibo: '微博',
      douyin: '抖音', xiaohongshu: '小红书', kuaishou: '快手',
    };
    const DEFAULT_PLATFORMS = Object.keys(PLATFORM_LABELS);

    const COLS = [
      ['platform', '平台'], ['title', '标题'], ['author', '作者'],
      ['publish_time', '发布时间'], ['content_type', '形式'], ['duration_bucket', '时长'], ['engagement_level', '热度'],
      ['like_count', '点赞'], ['comment_count', '评论'], ['play_count', '播放'],
      ['url', '链接'],
    ];

    function api(command, payload, opts = {}) {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), opts.timeoutMs || 360000); // 默认 6 分钟，稍大于 graceMs
      return fetch('/multicrawl-api', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.assign({ command }, payload || {})),
        signal: ctrl.signal,
      }).then(async (r) => {
        const text = await r.text();
        try { return JSON.parse(text); }
        catch (e) { return { ok: false, error: 'HTTP ' + r.status + ' 非 JSON 响应', raw: text.slice(0, 200) }; }
      }).finally(() => clearTimeout(t));
    }

    // GET 版本：查询后台依赖安装状态 / 触发重装（后端 /multicrawl-api?action=...）
    function bootstrapApi(action) {
      const url = '/multicrawl-api?action=' + encodeURIComponent(action || 'bootstrap');
      return fetch(url, { method: 'GET' }).then(async (r) => {
        const text = await r.text();
        try { return JSON.parse(text); }
        catch (e) { return { ok: false, error: 'HTTP ' + r.status + ' 非 JSON 响应' }; }
      });
    }

    const S = {
      wrap: { padding: '20px 24px', maxWidth: 1080, margin: '0 auto', fontFamily: 'system-ui, sans-serif' },
      title: { fontSize: 18, fontWeight: 600, margin: '0 0 16px' },
      row: { display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: 12 },
      field: { display: 'flex', flexDirection: 'column', gap: 4 },
      label: { fontSize: 12, color: '#888' },
      input: { padding: '7px 10px', fontSize: 14, border: '1px solid #ccc', borderRadius: 6, minWidth: 200 },
      select: { padding: '7px 10px', fontSize: 14, border: '1px solid #ccc', borderRadius: 6 },
      btn: { padding: '8px 16px', fontSize: 14, border: 'none', borderRadius: 6, background: '#247bbf', color: '#fff', cursor: 'pointer' },
      btnDisabled: { padding: '8px 16px', fontSize: 14, border: 'none', borderRadius: 6, background: '#9db8cc', color: '#fff', cursor: 'not-allowed' },
      msg: { fontSize: 13, color: '#555', marginBottom: 12, minHeight: 18, maxHeight: 80, overflowY: 'auto' },
      loginRow: { display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
      chip: { display: 'flex', alignItems: 'center', gap: 6, padding: '4px 10px', border: '1px solid #ddd', borderRadius: 16, fontSize: 12 },
      dot: { width: 8, height: 8, borderRadius: '50%', display: 'inline-block' },
      linkBtn: { fontSize: 12, border: 'none', background: 'none', color: '#247bbf', cursor: 'pointer', padding: 0 },
      table: { borderCollapse: 'collapse', width: '100%', fontSize: 13 },
      th: { border: '1px solid #e3e3e3', padding: '6px 8px', textAlign: 'left', background: '#f5f5f5', position: 'sticky', top: 0 },
      td: { border: '1px solid #e3e3e3', padding: '6px 8px', verticalAlign: 'top' },
      empty: { color: '#999', fontSize: 13, marginTop: 8 },
      scroll: { maxHeight: 480, overflowY: 'auto', border: '1px solid #e3e3e3', borderRadius: 6 },
      healthBox: { fontSize: 12, color: '#555', marginBottom: 12, padding: '8px 12px', border: '1px solid #eee', borderRadius: 6, background: '#fafafa', whiteSpace: 'pre-wrap' },
      reportBox: { marginBottom: 12, padding: '8px 12px', border: '1px solid #eee', borderRadius: 6, background: '#fafafa', fontSize: 13 },
      reportTitle: { fontSize: 12, color: '#888', marginBottom: 6 },
      reportLine: { display: 'flex', alignItems: 'center', gap: 6, padding: '2px 0', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' },
      histBox: { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginBottom: 12, fontSize: 12 },
      opsBar: { display: 'flex', gap: 12, alignItems: 'center', marginBottom: 8 },
    };

    function labelOf(id) {
      return PLATFORM_LABELS[id] || id;
    }

    function Panel() {
      const [keyword, setKeyword] = React.useState('');
      const [platform, setPlatform] = React.useState('all');
      const [count, setCount] = React.useState('20');
      const [records, setRecords] = React.useState([]);
      const [message, setMessage] = React.useState('');
      const [busy, setBusy] = React.useState(false);
      const [status, setStatus] = React.useState(null);
      const [methods, setMethods] = React.useState({});
      const [method, setMethod] = React.useState('');
      const [saveFormats, setSaveFormats] = React.useState([]);
      const [platforms, setPlatforms] = React.useState(DEFAULT_PLATFORMS);
      const [health, setHealth] = React.useState(null);
      const [report, setReport] = React.useState(null);
      const [reportTargets, setReportTargets] = React.useState([]);
      const [batchId, setBatchId] = React.useState(null);
      const [history, setHistory] = React.useState([]);
      const [showHistDetail, setShowHistDetail] = React.useState(false);
      const [historyDetail, setHistoryDetail] = React.useState(null);
      const [histDetailId, setHistDetailId] = React.useState(null);
      const [confirmDeleteId, setConfirmDeleteId] = React.useState(null); // 二次确认：当前待删除的 batch_id
      const [confirmDeleteAll, setConfirmDeleteAll] = React.useState(false); // 全部删除的二次确认
      const [bootstrap, setBootstrap] = React.useState(null); // 依赖自安装状态
      const [confirmReinstall, setConfirmReinstall] = React.useState(false);
      const runningRef = React.useRef(false);

      React.useEffect(() => {
        api('list-platforms').then((d) => {
          if (d.ok) {
            if (d.methods) setMethods(d.methods);
            if (Array.isArray(d.platforms) && d.platforms.length) {
              const known = DEFAULT_PLATFORMS.filter((id) => d.platforms.includes(id));
              const extra = d.platforms.filter((id) => !PLATFORM_LABELS[id]);
              setPlatforms([...known, ...extra]);
            }
          }
        }).catch(() => {});
        api('status').then((d) => { if (d.ok) setStatus(d.status); }).catch(() => {});
        refreshHistory();
        refreshBootstrap();
      }, []);

      // 依赖自安装进度轮询：安装中每 1.5s 刷新，完成后停止
      async function refreshBootstrap() {
        try {
          const d = await bootstrapApi('bootstrap');
          if (d.ok) setBootstrap(d.status);
        } catch (e) { /* ignore */ }
      }

      React.useEffect(() => {
        if (!bootstrap || !bootstrap.running) return;
        const timer = setInterval(refreshBootstrap, 1500);
        return () => clearInterval(timer);
      }, [bootstrap && bootstrap.running]);

      async function refreshStatus() {
        try {
          const d = await api('status');
          if (d.ok) setStatus(d.status);
        } catch (e) { /* ignore */ }
      }

      async function refreshHistory() {
        try {
          const d = await api('history', { limit: 20 });
          if (d.ok) setHistory(d.history || []);
        } catch (e) { /* ignore */ }
      }

      async function viewHistory(h) {
        if (runningRef.current) return;
        runningRef.current = true;
        setBusy(true);
        setHistDetailId(h.batch_id);
        try {
          const d = await api('history-detail', { batch_id: h.batch_id }, { timeoutMs: 30000 });
          if (d.ok) {
            setHistoryDetail(d.batch);
            setRecords(d.batch.records || []);
            setReport(d.batch.report || null);
            setReportTargets(Object.keys(d.batch.report || {}));
            setBatchId(d.batch.batch_id);
            setKeyword(d.batch.keyword || '');
            setPlatform(typeof d.batch.platform === 'string' ? d.batch.platform : 'all');
            setShowHistDetail(true);
            setMessage('已加载历史批次 ' + h.batch_id + '（' + (d.batch.records || []).length + ' 条）');
          } else {
            setMessage('加载失败：' + (d.error || '未知错误'));
          }
        } catch (e) {
          setMessage('加载历史失败：' + e.message);
        } finally {
          runningRef.current = false;
          setBusy(false);
        }
      }

      async function deleteHistory(h) {
        if (runningRef.current) return;
        const bid = h.batch_id;
        // 二次点击确认（不用 window.confirm，嵌入式 webview 可能屏蔽原生对话框）
        if (confirmDeleteId !== bid) {
          setConfirmDeleteId(bid);
          setMessage('再点一次「确认删除」以删除「' + (h.keyword || bid) + '」（只删记录，导出文件保留）');
          return;
        }
        setConfirmDeleteId(null);
        runningRef.current = true;
        setBusy(true);
        setMessage('删除中……');
        try {
          const d = await api('delete-history', { batch_id: bid }, { timeoutMs: 30000 });
          if (d.ok) {
            setMessage('已删除历史记录 ' + bid + '（已导出的文件保留）');
            await refreshHistory();
            // 若当前正在回放这个批次，退出历史视图，避免展示已删数据
            if (showHistDetail && histDetailId === bid) {
              setShowHistDetail(false);
              setHistoryDetail(null);
              setRecords([]);
              setReport(null);
              setReportTargets([]);
              setBatchId(null);
              setHistDetailId(null);
            }
          } else {
            setMessage('删除失败：' + (d.error || '未知错误'));
          }
        } catch (e) {
          setMessage('删除请求失败：' + e.message);
        } finally {
          runningRef.current = false;
          setBusy(false);
        }
      }

      async function deleteAllHistory() {
        if (runningRef.current) return;
        // 二次点击确认
        if (!confirmDeleteAll) {
          setConfirmDeleteAll(true);
          setMessage('再点一次「确认全部删除」以清空全部历史（只删记录，导出文件保留）');
          return;
        }
        setConfirmDeleteAll(false);
        runningRef.current = true;
        setBusy(true);
        setMessage('删除中……');
        try {
          const d = await api('delete-all-history', {}, { timeoutMs: 60000 });
          if (d.ok) {
            setMessage(d.note || ('已删除 ' + d.deleted + ' 条历史记录'));
            await refreshHistory();
            // 清空后退出历史视图
            setShowHistDetail(false);
            setHistoryDetail(null);
            setRecords([]);
            setReport(null);
            setReportTargets([]);
            setBatchId(null);
            setHistDetailId(null);
            setConfirmDeleteId(null);
          } else {
            setMessage('全部删除失败：' + (d.error || '未知错误'));
          }
        } catch (e) {
          setMessage('全部删除请求失败：' + e.message);
        } finally {
          runningRef.current = false;
          setBusy(false);
        }
      }

      async function exportBatch(p) {
        if (runningRef.current) return;
        if (!p) { setMessage('请先搜索，再导出'); return; }
        runningRef.current = true;
        setBusy(true);
        setMessage('导出中……');
        try {
          const d = await api('save', { batch_id: p, formats: ['csv', 'xlsx'] }, { timeoutMs: 60000 });
          if (d.ok) {
            setMessage('已导出：' + (d.saved || []).join('；'));
            await refreshHistory();
          } else {
            setMessage('导出失败：' + (d.error || '未知错误'));
          }
        } catch (e) {
          setMessage('导出请求失败：' + e.message);
        } finally {
          runningRef.current = false;
          setBusy(false);
        }
      }

      async function reinstallRuntime() {
        if (runningRef.current) return;
        if (!confirmReinstall) {
          setConfirmReinstall(true);
          setMessage('再点一次「确认重装」以重新下载所有依赖与仓库（约数百 MB）');
          return;
        }
        setConfirmReinstall(false);
        runningRef.current = true;
        setMessage('重装依赖中……');
        try {
          const d = await bootstrapApi('bootstrap-reinstall');
          if (d.ok) {
            setBootstrap(d.status);
            setMessage('已开始重装依赖，请稍候');
          } else {
            setMessage('重装请求失败：' + (d.error || '未知错误'));
          }
        } catch (e) {
          setMessage('重装请求失败：' + e.message);
        } finally {
          runningRef.current = false;
        }
      }

      async function runHealth() {
        if (runningRef.current) return;
        runningRef.current = true;
        setBusy(true);
        setMessage('环境自检中……');
        try {
          const d = await api('health');
          if (d.ok) {
            setHealth(d.health);
            setMessage('环境自检完成');
          } else {
            setHealth(null);
            setMessage('自检失败：' + (d.error || '未知错误'));
          }
        } catch (e) {
          setHealth(null);
          setMessage('自检请求失败：' + e.message);
        } finally {
          runningRef.current = false;
          setBusy(false);
        }
      }

      async function run() {
        if (runningRef.current) return;
        if (installOngoing) { setMessage('依赖仍在后台安装中，请等待安装完成后再采集'); return; }
        if (!keyword.trim()) { setMessage('请先输入搜索关键词'); return; }
        runningRef.current = true;
        setBusy(true);
        setMessage('采集中……');
        setRecords([]);
        try {
          const d = await api('search', {
            platform, keyword: keyword.trim(), count: parseInt(count || '20', 10),
            method: method || undefined, save_formats: saveFormats.length ? saveFormats : undefined,
          }, { timeoutMs: 360000 });
          if (d.ok) {
            setRecords(d.records || []);
            setReport(d.report || null);
            setReportTargets(d.targets || []);
            setBatchId(d.batch_id || null);
            setShowHistDetail(false);
            refreshHistory();
            await refreshStatus();  // 采集可能触发登录态失效清理，同步 UI 登录状态
            const fails = (d.targets || []).filter((t) => d.report && d.report[t] && !d.report[t].ok);
            const m = '完成，共 ' + (d.records || []).length + ' 条' + (d.saved ? '，已保存到 ' + d.saved : '')
              + (fails.length ? '；' + fails.length + ' 个平台失败（见上方报告）' : '');
            setMessage(m);
          } else {
            setMessage('出错：' + (d.error || '未知错误') + (d.stderr ? '（详见：' + d.stderr + '）' : ''));
          }
        } catch (e) {
          setMessage('请求失败：' + e.message);
        } finally {
          runningRef.current = false;
          setBusy(false);
        }
      }

      async function login(p) {
        if (runningRef.current) return;
        if (installOngoing) { setMessage('依赖仍在后台安装中，请等待安装完成后再登录'); return; }
        runningRef.current = true;
        setBusy(true);
        setMessage('正在打开浏览器，请稍候……');
        try {
          const d = await api('login', { platform: p }, { timeoutMs: 360000 });
          if (d.ok) {
            setMessage('登录完成');
            await refreshStatus();
          } else {
            setMessage('登录失败：' + (d.error || '未知错误') + (d.stderr ? '（详见：' + d.stderr + '）' : ''));
          }
        } catch (e) {
          setMessage('登录请求失败：' + e.message);
        } finally {
          runningRef.current = false;
          setBusy(false);
        }
      }

      async function doLogout(p) {
        if (runningRef.current) return;
        runningRef.current = true;
        setBusy(true);
        setMessage('退出登录中……');
        try {
          const d = await api('logout', { platform: p }, { timeoutMs: 30000 });
          if (d.ok) {
            setStatus(d.status);
            setMessage('已退出登录' + (p === 'all' ? '（全部平台）' : '「' + labelOf(p) + '」'));
          } else {
            setMessage('退出失败：' + (d.error || '未知错误'));
          }
        } catch (e) {
          setMessage('退出请求失败：' + e.message);
        } finally {
          runningRef.current = false;
          setBusy(false);
        }
      }

      const statusOf = (p) => (status && status[p]) || { need_login: false, ready: false };
      const currentMethods = (methods && methods[platform]) || [];
      // 依赖后台安装期间，PYTHONPATH 尚未就绪，此时搜索/登录必然失败。
      const installOngoing = !!(bootstrap && bootstrap.running);

      function toggleFormat(ext) {
        setSaveFormats((prev) => (prev.includes(ext) ? prev.filter((x) => x !== ext) : [...prev, ext]));
      }

      return h('div', { style: S.wrap },
        h('h2', { style: S.title }, '多平台内容采集'),
        bootstrap
          ? h('div', { style: Object.assign({}, S.healthBox, {
              border: '1px solid ' + (bootstrap.error ? '#f0c0c0' : (bootstrap.running ? '#c8dc60' : '#d8e8d8')),
            }) },
              h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
                h('span', { style: { fontWeight: 600 } },
                  bootstrap.running
                    ? '依赖安装中：' + (bootstrap.step || bootstrap.phase || '启动中')
                    : (bootstrap.error ? '依赖安装失败' : '环境依赖已就绪')),
                h('button', {
                  style: S.linkBtn, disabled: busy || bootstrap.running,
                  onClick: reinstallRuntime,
                }, confirmReinstall ? '确认重装' : '重装依赖'),
              ),
              bootstrap.steps && bootstrap.steps.length
                ? h('div', { style: { marginTop: 6, lineHeight: 1.7 } },
                    bootstrap.steps.map((s) => h('div', { key: s.id },
                      (s.done ? '✓ ' : (s.error ? '✗ ' : '· ')) +
                      ({ 'clone:multicrawl': 'Python 库 multicrawl',
                         'clone:spiderXhs': '小红书 Spider_XHS',
                         'clone:mediaCrawler': 'MediaCrawler',
                         pip: 'Python 依赖包' }[s.id] || s.id) +
                      (s.error ? '：' + String(s.error).slice(0, 80) : ''),
                    )),
                  )
                : null,
              bootstrap.root
                ? h('div', { style: { marginTop: 4, color: '#999', fontSize: 11 } },
                    '依赖目录：' + bootstrap.root + (bootstrap.rootDirSource === 'configured' ? '（自定义）' : '（插件私有）'))
                : null,
            )
          : null,
        h('div', { style: S.row },
          h('label', { style: S.field },
            h('span', { style: S.label }, '搜索关键词（自己输入）'),
            h('input', { style: S.input, value: keyword, placeholder: '输入任意关键词，例如：AI', onChange: (e) => setKeyword(e.target.value) }),
          ),
          h('label', { style: S.field },
            h('span', { style: S.label }, '平台'),
            h('select', { style: S.select, value: platform, onChange: (e) => { setPlatform(e.target.value); setMethod(''); } },
              h('option', { value: 'all' }, '全部平台'),
              platforms.map((id) => h('option', { key: id, value: id }, labelOf(id))),
            ),
          ),
          platform !== 'all' && currentMethods.length > 1
            ? h('label', { style: S.field },
                h('span', { style: S.label }, '方式'),
                h('select', { style: S.select, value: method || (currentMethods[0] && currentMethods[0].id), onChange: (e) => setMethod(e.target.value) },
                  currentMethods.map((m) => h('option', { key: m.id, value: m.id }, m.name + '（' + m.tier + '档）')),
                ),
              )
            : null,
          h('label', { style: S.field },
            h('span', { style: S.label }, '期望条数'),
            h('input', { style: Object.assign({}, S.input, { minWidth: 70 }), type: 'number', value: count, min: 1, max: 200, onChange: (e) => setCount(e.target.value) }),
          ),
          h('div', { style: S.field },
            h('span', { style: S.label }, '保存格式（自动存到 Documents/multicrawl）'),
            h('div', { style: { display: 'flex', gap: 14, alignItems: 'center' } },
              h('label', { style: { display: 'flex', alignItems: 'center', gap: 4, fontSize: 13, cursor: 'pointer' } },
                h('input', { type: 'checkbox', checked: saveFormats.includes('csv'), onChange: () => toggleFormat('csv') }),
                '.csv（通用表格，Excel/WPS 直接打开）',
              ),
              h('label', { style: { display: 'flex', alignItems: 'center', gap: 4, fontSize: 13, cursor: 'pointer' } },
                h('input', { type: 'checkbox', checked: saveFormats.includes('xlsx'), onChange: () => toggleFormat('xlsx') }),
                '.xlsx（Excel 工作簿，冻结表头+列宽）',
              ),
            ),
          ),
          h('button', { style: (busy || installOngoing) ? S.btnDisabled : S.btn, disabled: busy || installOngoing, onClick: run },
            installOngoing ? '依赖安装中…' : (busy ? '采集中…' : '开始采集')),
        ),

        h('div', { style: S.loginRow },
          platforms.map((id) => {
            const st = statusOf(id);
            const state = st.state || (st.ready ? 'ready' : 'need_login');
            const ready = state === 'ready';
            const expired = state === 'expired';
            return h('span', { key: id, style: S.chip, title: expired ? (st.detail || '登录态已过期') : undefined },
              h('span', { style: Object.assign({}, S.dot, { background: ready ? '#3aa05a' : (expired ? '#d9822b' : '#c9c9c9') }) }),
              labelOf(id) + (ready ? '·已登录' : (expired ? '·登录过期' : '·未登录')),
              st.need_login ? h('button', { style: S.linkBtn, disabled: busy || installOngoing, onClick: () => login(id) }, expired ? '重新登录' : '扫码登录') : null,
              ready ? h('button', { style: S.linkBtn, disabled: busy || installOngoing, onClick: () => doLogout(id) }, '退出') : null,
            );
          }),
          h('button', { style: S.linkBtn, disabled: busy || installOngoing, onClick: () => doLogout('all') }, '退出全部'),
          h('button', { style: S.linkBtn, disabled: busy, onClick: refreshStatus }, '刷新'),
          h('button', { style: S.linkBtn, disabled: busy || installOngoing, onClick: runHealth }, '环境自检'),
        ),

        health
          ? h('div', { style: S.healthBox },
              'Python ' + (health.python || '?') + '\n' +
              'playwright: ' + (health.playwright || '?') + (health.playwright_browser ? '（浏览器 ' + health.playwright_browser + '）' : '') + '\n' +
              'curl_cffi: ' + (health.curl_cffi || '?') + '  httpx: ' + (health.httpx || '?') + '  openpyxl: ' + (health.openpyxl || '?'))
          : null,

        h('div', { style: S.msg }, message),

        report
          ? h('div', { style: S.reportBox },
              h('div', { style: S.reportTitle }, '逐平台采集报告（' + (showHistDetail ? '历史批次回放' : '本次搜索') + '）'),
              reportTargets.map((t) => {
                const rp = report[t];
                const ok = rp && rp.ok;
                return h('div', { key: t, style: S.reportLine },
                  h('span', { style: Object.assign({}, S.dot, { background: ok ? '#3aa05a' : '#d94a4a' }) }),
                  h('span', { style: { fontWeight: 600 } }, labelOf(t)),
                  ok
                    ? h('span', {}, '成功 ' + rp.count + ' 条')
                    : h('span', { style: { color: '#b33434' } }, '失败：' + (rp.error ? String(rp.error).slice(0, 90) : '未知原因（多为登录态过期，请点击上方「重新登录」）')),
                );
              }),
            )
          : null,

        history.length > 0
          ? h('div', { style: S.histBox },
              h('span', { style: { fontSize: 12, color: '#888', marginRight: 2 } }, '历史搜索：'),
              h('button', {
                style: Object.assign({}, S.linkBtn, { color: '#b33434', fontWeight: confirmDeleteAll ? 700 : 400 }),
                disabled: busy,
                title: '删除全部历史（已导出的文件保留）',
                onClick: deleteAllHistory,
              }, confirmDeleteAll ? '确认全部删除' : '全部删除'),
              history.map((hst) => h('span', {
                key: hst.batch_id,
                style: { display: 'inline-flex', alignItems: 'center', gap: 2, border: '1px solid #e3e3e3', borderRadius: 4, padding: '2px 6px' },
              },
                h('button', {
                  style: S.linkBtn, disabled: busy,
                  onClick: () => viewHistory(hst),
                }, hst.keyword + ' ' + hst.time + '（' + hst.total + ' 条）'),
                h('button', {
                  style: Object.assign({}, S.linkBtn, { color: '#b33434', fontWeight: confirmDeleteId === hst.batch_id ? 700 : 400 }), disabled: busy,
                  title: '删除这条历史（已导出的文件保留）',
                  onClick: () => deleteHistory(hst),
                }, confirmDeleteId === hst.batch_id ? '确认删除' : '✕'),
              )),
            )
          : null,

        records.length > 0
          ? h('div', null,
              h('div', { style: S.opsBar },
                h('span', { style: { fontSize: 13, color: '#555' } },
                  (showHistDetail ? '历史批次 ' + histDetailId + ' 回放，' : '') + '共 ' + records.length + ' 条'),
                h('button', { style: S.linkBtn, disabled: busy || !batchId, onClick: () => exportBatch(batchId) }, '导出 csv + xlsx'),
                showHistDetail
                  ? h('button', {
                      style: S.linkBtn, disabled: busy,
                      onClick: () => { setShowHistDetail(false); setReport(null); setReportTargets([]); setRecords([]); setBatchId(null); },
                    }, '退出历史视图')
                  : null,
              ),
              h('div', { style: S.scroll },
                h('table', { style: S.table },
                  h('thead', null,
                    h('tr', null, COLS.map((c) => h('th', { key: c[0], style: S.th }, c[1])))),
                  h('tbody', null,
                    records.map((r, i) => h('tr', { key: i },
                      COLS.map((c) => {
                        const v = r[c[0]];
                        if (c[0] === 'url') {
                          return h('td', { key: c[0], style: S.td }, v ? h('a', { href: v, target: '_blank', rel: 'noopener noreferrer' }, '打开') : '');
                        }
                        return h('td', { key: c[0], style: S.td }, v == null ? '' : String(v));
                      })))),
                ),
              ),
            )
          : h('div', { style: S.empty }, '输入关键词并点击「开始采集」，结果将在这里显示。'),
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: 'multicrawl', order: 5, label: '多平台采集',
        }, () => h('span', { 'aria-hidden': true }, '搜')));

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main', key: 'multicrawl',
        }, Panel));
      },
    };
  },
});
