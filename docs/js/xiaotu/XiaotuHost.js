/**
 * 晓图宿主封装：供晓色 / 晓阶 / 晓摹等父页面调用。
 * 协议见 docs/晓图_定位与嵌入接口.md
 */
(function (global) {
  'use strict';

  var DEFAULT_PAGE = '/Xiaotu?embed=1';

  function uid() {
    return 'xt_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  function toDataUrl(image) {
    if (typeof image === 'string') {
      return Promise.resolve(image);
    }
    if (typeof Blob !== 'undefined' && image instanceof Blob) {
      return new Promise(function (resolve, reject) {
        var fr = new FileReader();
        fr.onload = function () { resolve(fr.result); };
        fr.onerror = function () { reject(new Error('读图失败')); };
        fr.readAsDataURL(image);
      });
    }
    return Promise.reject(new Error('image 须为 dataURL / Blob / File'));
  }

  function ensureOverlay() {
    var id = 'xiaotu-host-overlay';
    var el = document.getElementById(id);
    if (el) return el;
    el = document.createElement('div');
    el.id = id;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', '晓图');
    el.style.cssText = [
      'position:fixed', 'inset:0', 'z-index:100000',
      'background:rgba(0,0,0,0.35)', 'display:flex',
      'align-items:stretch', 'justify-content:stretch',
      'padding:0', 'margin:0'
    ].join(';');
    var frame = document.createElement('iframe');
    frame.id = 'xiaotu-host-iframe';
    frame.title = '晓图';
    frame.style.cssText = 'flex:1;width:100%;height:100%;border:0;background:#F2F2F7;';
    frame.allow = 'clipboard-write';
    el.appendChild(frame);
    document.body.appendChild(el);
    return el;
  }

  function openXiaotu(options) {
    options = options || {};
    var pageUrl = options.pageUrl || DEFAULT_PAGE;
    if (pageUrl.indexOf('embed=') < 0) {
      pageUrl += (pageUrl.indexOf('?') >= 0 ? '&' : '?') + 'embed=1';
    }

    return toDataUrl(options.image).then(function (dataUrl) {
      return new Promise(function (resolve, reject) {
        var overlay = ensureOverlay();
        var iframe = document.getElementById('xiaotu-host-iframe');
        var requestId = uid();
        var settled = false;

        function cleanup() {
          window.removeEventListener('message', onMessage);
          if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
        }

        function finish(value) {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(value);
        }

        function fail(err) {
          if (settled) return;
          settled = true;
          cleanup();
          reject(err instanceof Error ? err : new Error(String(err)));
        }

        function onMessage(ev) {
          var data = ev && ev.data;
          if (!data || data.source !== 'wuxiao-xiaotu') return;
          if (data.type === 'xiaotu:ready') {
            iframe.contentWindow.postMessage({
              source: 'wuxiao-xiaotu-host',
              type: 'xiaotu:load',
              requestId: requestId,
              image: dataUrl
            }, '*');
            return;
          }
          if (data.type === 'xiaotu:error' && (!data.requestId || data.requestId === requestId)) {
            fail(data.message || '晓图错误');
            return;
          }
          if (data.type === 'xiaotu:cancel') {
            finish(null);
            return;
          }
          if ((data.type === 'xiaotu:done' || data.type === 'xiaotu:exported') &&
              data.requestId === requestId) {
            finish({
              dataUrl: data.dataUrl,
              mime: data.mime || 'image/jpeg',
              width: data.width,
              height: data.height,
              params: data.params || null
            });
          }
        }

        window.addEventListener('message', onMessage);
        iframe.onload = function () { /* ready 由页内发出 */ };
        iframe.src = pageUrl;
      });
    });
  }

  var api = { open: openXiaotu, openXiaotu: openXiaotu, DEFAULT_PAGE: DEFAULT_PAGE };
  global.XiaotuHost = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
