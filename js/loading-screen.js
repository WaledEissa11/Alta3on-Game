// loading-screen.js — pure DOM. No dependencies. Retry button appears after retryTimeout seconds
// with no progress update.
export function createLoadingScreen(options = {}) {
  const cfg = Object.assign({
    title: 'جارٍ التحميل',
    retryText: 'إعادة المحاولة',
    retryHint: 'الاتصال بطيء — يمكنك إعادة المحاولة',
    retryTimeout: 15,
    parent: (typeof document !== 'undefined' ? document.body : null)
  }, options);

  let root = null, bar = null, fill = null, msgEl = null, retryBtn = null;
  let retryCallback = null;
  let timeSinceProgress = 0;
  let lastProgress = -1;
  let retryShown = false;
  let mounted = false;

  function build() {
    root = document.createElement('div');
    root.style.cssText = [
      'position:fixed', 'inset:0', 'z-index:9999',
      'background:rgba(11,12,13,0.94)',
      'display:flex', 'flex-direction:column',
      'align-items:center', 'justify-content:center',
      'color:#e6e1d3', 'font-family:"Cairo",sans-serif',
      'direction:rtl'
    ].join(';');

    const h = document.createElement('div');
    h.textContent = cfg.title;
    h.style.cssText = 'font-size:24px;margin-bottom:24px;font-weight:600';
    root.appendChild(h);

    bar = document.createElement('div');
    bar.style.cssText = 'width:320px;height:6px;background:rgba(230,225,211,0.14);overflow:hidden';
    fill = document.createElement('div');
    fill.style.cssText = 'height:100%;width:0%;background:#b02a22;transition:width 0.2s ease';
    bar.appendChild(fill);
    root.appendChild(bar);

    msgEl = document.createElement('div');
    msgEl.textContent = '';
    msgEl.style.cssText = 'font-size:14px;margin-top:12px;opacity:0.85;min-height:22px';
    root.appendChild(msgEl);

    retryBtn = document.createElement('button');
    retryBtn.textContent = cfg.retryText;
    retryBtn.style.cssText = [
      'margin-top:24px', 'padding:12px 32px',
      'background:transparent', 'color:#e6e1d3',
      'border:1px solid rgba(230,225,211,0.34)',
      'font-family:"Cairo",sans-serif', 'font-size:15px',
      'font-weight:600', 'cursor:pointer', 'display:none'
    ].join(';');
    retryBtn.addEventListener('click', function () {
      if (retryCallback) retryCallback();
    });
    root.appendChild(retryBtn);
  }

  function mount() {
    if (mounted) return;
    if (!cfg.parent) return;
    if (!root) build();
    cfg.parent.appendChild(root);
    mounted = true;
  }

  function show() {
    if (!root) return;
    root.style.display = 'flex';
  }

  function hide() {
    if (!root) return;
    root.style.display = 'none';
  }

  function setProgress(fraction) {
    const p = Math.max(0, Math.min(1, fraction));
    if (p !== lastProgress) {
      lastProgress = p;
      timeSinceProgress = 0;
    }
    if (fill) fill.style.width = (p * 100).toFixed(1) + '%';
  }

  function setMessage(text) {
    if (msgEl) msgEl.textContent = text || '';
  }

  function onRetry(cb) {
    retryCallback = (typeof cb === 'function') ? cb : null;
  }

  function update(dt) {
    if (!mounted) return;
    if (retryShown) return;
    timeSinceProgress += dt;
    if (timeSinceProgress >= cfg.retryTimeout) {
      retryShown = true;
      if (retryBtn) retryBtn.style.display = 'inline-block';
      setMessage(cfg.retryHint);
    }
  }

  function reset() {
    timeSinceProgress = 0;
    lastProgress = -1;
    retryShown = false;
    if (fill) fill.style.width = '0%';
    if (retryBtn) retryBtn.style.display = 'none';
    setMessage('');
  }

  function destroy() {
    if (root && root.parentNode) root.parentNode.removeChild(root);
    root = bar = fill = msgEl = retryBtn = null;
    mounted = false;
  }

  return { mount, show, hide, setProgress, setMessage, onRetry, update, reset, destroy };
}
