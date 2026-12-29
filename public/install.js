(function () {
  var checksEl = document.getElementById('checks');
  var report = [];
  var results = {};
  var bip = null;
  var done = false;            // 설치 창을 띄웠으면 이후 타이머가 결과를 덮어쓰지 않게 한다
  var started = Date.now();
  var SCOPE = new URL('./', location.href).href;   // 앱 범위(이 페이지가 있는 폴더)

  function item(key, state, title, detail) {
    results[key] = state;
    var li = document.getElementById('c-' + key);
    if (!li) {
      li = document.createElement('li');
      li.id = 'c-' + key;
      checksEl.appendChild(li);
    }
    li.className = state;
    var sym = state === 'ok' ? '✓' : state === 'bad' ? '!' : '…';
    li.innerHTML = '<span class="mark" aria-hidden="true"></span><div><b></b><span class="d"></span></div>';
    li.querySelector('.mark').textContent = sym;
    li.querySelector('b').textContent = title;
    li.querySelector('.d').textContent = detail || '';
    var line = '[' + state + '] ' + key + ': ' + title + (detail ? ' — ' + detail : '');
    report = report.filter(function (r) { return r.indexOf('] ' + key + ':') < 0; });
    report.push(line);
    renderReport();
  }

  function renderReport() {
    document.getElementById('report').value =
      ['맛핀 설치 점검 ' + new Date().toISOString(), navigator.userAgent, location.href].concat(report).join('\n');
  }

  function verdict(kind, title, body) {
    var v = document.getElementById('verdict');
    v.className = 'verdict is-' + kind;
    document.getElementById('verdictTitle').textContent = title;
    document.getElementById('verdictBody').textContent = body;
  }

  // ---- 1. 어디서 열었나 ----
  var ua = navigator.userAgent;
  var inApp = /KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|Line\//i.test(ua);
  var samsung = (ua.match(/SamsungBrowser\/([\d.]+)/) || [])[1];
  var chrome = (ua.match(/Chrome\/([\d.]+)/) || [])[1];
  var isIOS = /iPhone|iPad|iPod/.test(ua);
  var browser = inApp ? '앱 내 브라우저(카카오톡 등)' : samsung ? '삼성 인터넷 ' + samsung : chrome ? '크롬 계열 ' + chrome : isIOS ? '아이폰 사파리' : '기타';
  item('browser', inApp ? 'bad' : 'ok', '브라우저: ' + browser,
    inApp ? '이 화면에서는 설치할 수 없습니다. ⋮ › 다른 브라우저로 열기를 누르세요.' : '');

  var standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (standalone) item('mode', 'ok', '설치한 앱으로 열려 있습니다', '');

  item('https', location.protocol === 'https:' ? 'ok' : 'bad', location.protocol === 'https:' ? '보안 연결(https)' : '보안 연결(https)이 아닙니다. https:// 주소로 다시 열어 주세요.', location.origin);

  // ---- 2. 서비스워커 ----
  function checkWorker() {
    if (!('serviceWorker' in navigator)) {
      item('sw', 'bad', '앱 파일 저장 기능을 쓸 수 없는 브라우저', '비밀 모드, 사생활 보호 모드면 꺼 주세요.');
      return Promise.resolve();
    }
    return navigator.serviceWorker.getRegistrations().then(function (regs) {
      var mine = regs.filter(function (r) { return r.scope.indexOf(SCOPE) === 0; });
      if (!mine.length) {
        item('sw', 'wait', '앱 파일 저장 기능 등록 전', '맛핀 첫 화면을 한 번 연 뒤 다시 오세요.');
        return;
      }
      var r = mine[0];
      var w = r.active || r.waiting || r.installing;
      var state = r.active ? 'ok' : 'wait';
      item('sw', state, r.active ? '앱 파일 저장 기능 작동 중' : '앱 파일 저장 기능 준비 중',
        (w ? w.scriptURL.replace(location.origin, '') + ' · ' + w.state : '') + (r.waiting ? ' · 새 버전 대기 중' : '') +
        (navigator.serviceWorker.controller ? ' · 이 화면에 적용 중' : ' · 이 화면에는 아직 적용 안 됨'));
    }).catch(function (e) { item('sw', 'bad', '앱 파일 저장 기능 확인 실패', String(e)); });
  }

  // ---- 3. 브라우저가 받는 매니페스트(서비스워커를 거친 판) ----
  function loadImage(src) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () { resolve({ src: src, w: img.naturalWidth, h: img.naturalHeight }); };
      img.onerror = function () { resolve({ src: src, w: 0, h: 0 }); };
      img.src = src + (src.indexOf('?') < 0 ? '?' : '&') + 'check=' + started;
    });
  }

  function checkManifest() {
    var link = document.querySelector('link[rel=manifest]');
    var url = new URL(link.getAttribute('href'), location.href).href;
    return fetch(url, { cache: 'no-store' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (m) {
      var missing = [];
      if (!m.name && !m.short_name) missing.push('이름');
      if (!m.start_url) missing.push('시작 주소');
      if (['standalone', 'fullscreen', 'minimal-ui'].indexOf(m.display) < 0) missing.push('표시 방식');
      var icons = m.icons || [];
      var png = icons.filter(function (i) { return /png/.test(i.type || i.src) && (i.purpose || 'any').indexOf('any') >= 0; });
      var has = function (n) { return png.some(function (i) { return (i.sizes || '').split(' ').some(function (s) { return parseInt(s, 10) >= n; }); }); };
      if (!has(192)) missing.push('PNG 192 아이콘');
      if (!has(512)) missing.push('PNG 512 아이콘');
      item('manifest', missing.length ? 'bad' : 'ok',
        missing.length ? '매니페스트에 빠진 것: ' + missing.join(', ') : '매니페스트 정상',
        '아이콘 ' + icons.map(function (i) { return i.src + '(' + i.sizes + ')'; }).join(', ') +
        (missing.length && missing.join().indexOf('PNG') >= 0 ? ' — 예전 버전이 남아 있습니다. 아래 「저장된 앱 파일 비우고 다시 받기」를 누르세요.' : ''));
      return Promise.all(icons.filter(function (i) { return /png/.test(i.type || i.src); }).map(function (i) {
        return loadImage(new URL(i.src, url).href).then(function (r) {
          var want = parseInt(i.sizes, 10);
          return { ok: r.w > 0 && (!want || r.w === want), text: i.src + ' ' + (r.w ? r.w + '×' + r.h : '못 받음') };
        });
      })).then(function (list) {
        var bad = list.filter(function (x) { return !x.ok; });
        item('icons', bad.length ? 'bad' : 'ok', bad.length ? '아이콘 일부를 못 받음' : '아이콘 받기 정상',
          list.map(function (x) { return x.text; }).join(' · '));
      });
    }).catch(function (e) { item('manifest', 'bad', '매니페스트를 못 받음', String(e)); });
  }

  // ---- 4. 이미 설치됐나(크롬 안드로이드) ----
  function checkInstalled() {
    if (!navigator.getInstalledRelatedApps) return Promise.resolve();
    return navigator.getInstalledRelatedApps().then(function (apps) {
      if (apps && apps.length) {
        item('installed', 'ok', '이미 설치돼 있습니다', '그래서 메뉴에 「설치」 대신 「열기」가 나옵니다. 앱 목록에서 맛핀을 찾으세요.');
        results.alreadyInstalled = true;
      }
    }).catch(function () {});
  }

  // ---- 5. 설치 신호 ----
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    bip = e;
    document.getElementById('install').hidden = false;
    item('signal', 'ok', '브라우저가 설치를 허용했습니다', ((Date.now() - started) / 1000).toFixed(1) + '초 만에 신호');
    decide();
  });
  window.addEventListener('appinstalled', function () {
    done = true;
    item('signal', 'ok', '설치 완료', '홈 화면의 맛핀 아이콘으로 여세요.');
    verdict('ok', '설치했습니다', '홈 화면이나 앱 목록에서 맛핀을 여세요.');
  });

  document.getElementById('install').addEventListener('click', function () {
    if (!bip) return;
    var e = bip;
    done = true;
    clearInterval(timer);
    document.getElementById('install').hidden = true;
    Promise.resolve(e.prompt()).then(function () { return e.userChoice; }).then(function (c) {
      if (c.outcome === 'accepted') {
        item('signal', 'ok', '설치를 시작했습니다', '잠시 뒤 홈 화면에 맛핀 아이콘이 생깁니다.');
        verdict('ok', '설치를 시작했습니다', '홈 화면이나 앱 목록에서 맛핀을 여세요.');
      } else {
        item('signal', 'wait', '설치를 취소했습니다', '새로고침하면 다시 설치할 수 있습니다.');
        verdict('wait', '설치를 취소했습니다', '새로고침한 뒤 다시 「지금 설치」를 누를 수 있습니다.');
      }
    }, function () {
      item('signal', 'bad', '설치 창을 띄우지 못했습니다', '새로고침한 뒤 다시 눌러 주세요.');
    });
  });

  function decide() {
    if (done) return;
    if (standalone) { verdict('ok', '이미 앱으로 열려 있습니다', '설치가 끝난 상태입니다.'); return; }
    if (inApp) { verdict('bad', '카카오톡 내 브라우저입니다', '⋮ › 다른 브라우저로 열기를 누른 뒤 이 페이지를 다시 여세요.'); return; }
    if (results.alreadyInstalled) { verdict('ok', '이미 설치돼 있습니다', '앱 목록에서 맛핀을 찾아 여세요.'); return; }
    if (bip) { verdict('ok', '설치할 수 있습니다', '아래 「지금 설치」를 누르세요.'); return; }
    if (results.manifest === 'bad' || results.icons === 'bad') {
      verdict('bad', '예전에 받아 둔 파일이 설치를 막고 있습니다', '「저장된 앱 파일 비우고 다시 받기」를 누른 뒤 다시 점검하세요.'); return;
    }
    if (isIOS) { verdict('ok', '아이폰은 사파리 공유 버튼에서 설치합니다', '공유 › 홈 화면에 추가를 누르세요.'); return; }
    if (Date.now() - started < 12000) { verdict('wait', '확인하는 중…', '브라우저의 설치 신호를 기다립니다. 화면을 한 번 눌러 주세요.'); return; }
    if (samsung) {
      verdict('wait', '조건은 모두 맞습니다', '삼성 인터넷은 신호를 따로 보내지 않을 수 있습니다. 주소창의 ⤓ 아이콘이나 ≡ › 현재 페이지 추가 › 홈 화면을 쓰세요.');
    } else {
      verdict('bad', '조건은 맞는데 브라우저가 설치 신호를 보내지 않았습니다', '아래 결과를 복사해 보내 주세요. 「저장된 앱 파일 비우고 다시 받기」를 한 번 해 보는 것도 좋습니다.');
    }
  }

  // ---- 초기화 ----
  document.getElementById('reset').addEventListener('click', function () {
    var btn = this;
    btn.disabled = true;
    btn.textContent = '비우는 중…';
    var jobs = [];
    if ('serviceWorker' in navigator) {
      jobs.push(navigator.serviceWorker.getRegistrations().then(function (regs) {
        return Promise.all(regs.filter(function (r) { return r.scope.indexOf(SCOPE) === 0; })
          .map(function (r) { return r.unregister(); }));
      }));
    }
    if (window.caches) {
      // 맛핀이 만드는 캐시만 지운다: workbox 미리 받기(이름에 범위가 붙음)와 데이터 캐시.
      jobs.push(caches.keys().then(function (keys) {
        return Promise.all(keys.filter(function (k) {
          return k === 'matpin-data' || (k.indexOf('workbox-precache') === 0 && k.indexOf(SCOPE) >= 0);
        }).map(function (k) { return caches.delete(k); }));
      }));
    }
    Promise.all(jobs).then(function () {
      // 앱 첫 화면을 열면 새 서비스워커가 새 파일로 다시 받는다.
      location.replace('./?fresh=' + Date.now());
    }, function () { location.reload(); });
  });

  // ---- 복사 ----
  document.getElementById('copy').addEventListener('click', function () {
    var ta = document.getElementById('report');
    var btn = this;
    function ok() { btn.textContent = '복사됨'; setTimeout(function () { btn.textContent = '결과 복사'; }, 1400); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(ta.value).then(ok, function () { ta.select(); document.execCommand('copy'); ok(); });
    } else { ta.select(); document.execCommand('copy'); ok(); }
  });

  Promise.all([checkWorker(), checkManifest(), checkInstalled()]).then(function () {
    if (!bip) item('signal', 'wait', '설치 신호 기다리는 중', '화면을 한 번 누르면 빨라질 수 있습니다.');
    decide();
  });
  // 신호가 늦게 올 수 있어 잠시 더 지켜본다.
  var ticks = 0;
  var timer = setInterval(function () {
    ticks++;
    checkWorker();
    if (!bip && ticks >= 6) item('signal', 'bad', '설치 신호가 오지 않았습니다', ((Date.now() - started) / 1000).toFixed(0) + '초 기다림');
    decide();
    if (bip || ticks >= 6) clearInterval(timer);
  }, 2500);
})();
