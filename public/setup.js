(function () {
  // 앱과 같은 키를 쓴다. 이 키는 도메인 제한이 걸린 공개용이라 노출돼도 문제없다.
  var APP_KEY = '489abbeb60a4ef5ff58d960dcaeecb4e';

  var statusEl = document.getElementById('status');
  var textEl = document.getElementById('statusText');
  var detailEl = document.getElementById('statusDetail');
  var originEl = document.getElementById('originText');
  var recheckBtn = document.getElementById('recheck');

  originEl.textContent = location.origin;
  document.getElementById('domDeploy').textContent = 'https://matpin.pages.dev';

  function setState(kind, title, detail) {
    statusEl.className = 'status is-' + kind;
    textEl.textContent = title;
    detailEl.textContent = detail;
  }

  // 스크립트를 실제로 붙여 본다. 도메인이 등록돼 있지 않으면 카카오가 401 을 주고
  // window.kakao 가 끝내 정의되지 않는다. 그게 유일하게 믿을 수 있는 신호다.
  function check() {
    recheckBtn.disabled = true;
    setState('wait', '확인하는 중…', '이 주소로 지도 SDK를 실제로 불러 봅니다.');

    // 이전 시도의 흔적을 지워 매번 새로 판단하게 한다.
    try { delete window.kakao; } catch (e) { window.kakao = undefined; }
    var old = document.getElementById('kakaoProbe');
    if (old) old.parentNode.removeChild(old);

    var done = false;
    function finish() {
      if (done) return;
      done = true;
      recheckBtn.disabled = false;
      if (window.kakao && window.kakao.maps) {
        setState('ok', '지도가 켜졌습니다', '이 주소는 카카오 콘솔에 등록돼 있습니다. 맛핀에서 지도가 보입니다.');
        document.getElementById('autoNote').hidden = true;
        var t = document.getElementById('troubles');
        if (t) t.open = false;
      } else {
        setState(
          'bad',
          '아직 등록되지 않았습니다',
          '카카오가 이 주소의 요청을 거절했습니다(domain mismatched). 아래 순서대로 등록한 뒤 다시 확인을 눌러 주세요.'
        );
      }
    }

    var s = document.createElement('script');
    s.id = 'kakaoProbe';
    // 캐시된 성공/실패 응답을 다시 쓰지 않도록 매번 다른 주소로 요청한다.
    s.src = 'https://dapi.kakao.com/v2/maps/sdk.js?autoload=false&appkey=' + APP_KEY + '&_=' + Date.now();
    s.onload = function () { setTimeout(finish, 60); };
    s.onerror = function () { finish(); };
    document.head.appendChild(s);
    // 응답이 아예 안 오는 경우(네트워크 차단 등)도 매달리지 않게 한다.
    setTimeout(finish, 8000);
  }

  recheckBtn.addEventListener('click', function () { tries = 0; check(); });

  // 등록하고 돌아왔을 때 다시 누르게 하지 않는다. 빨간불인 동안만 15초마다 조용히 재확인하고,
  // 초록이 되거나 10분이 지나면 멈춘다. 탭이 안 보이면 쉰다.
  var tries = 0;
  var MAX_TRIES = 40;
  var autoNote = document.getElementById('autoNote');

  function scheduleAuto() {
    autoNote.hidden = false;
    setTimeout(function tick() {
      if (statusEl.classList.contains('is-ok')) { autoNote.hidden = true; return; }
      if (tries >= MAX_TRIES) {
        autoNote.textContent = '자동 확인을 멈췄습니다. 등록을 마친 뒤 "다시 확인"을 눌러 주세요.';
        return;
      }
      if (document.hidden) { setTimeout(tick, 3000); return; }
      tries++;
      check();
      setTimeout(tick, 15000);
    }, 15000);
  }

  check();
  scheduleAuto();

  // ---- 복사 ----
  function copy(text, btn) {
    function ok() {
      var before = btn.textContent;
      btn.textContent = '복사됨';
      btn.classList.add('copied');
      setTimeout(function () { btn.textContent = before; btn.classList.remove('copied'); }, 1400);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(ok, function () { fallback(text, ok); });
    } else {
      fallback(text, ok);
    }
  }
  function fallback(text, ok) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); ok(); } catch (e) { /* 수동 복사 */ }
    document.body.removeChild(ta);
  }

  var buttons = document.querySelectorAll('[data-copy]');
  for (var i = 0; i < buttons.length; i++) {
    (function (btn) {
      btn.addEventListener('click', function () {
        var src = document.getElementById(btn.getAttribute('data-copy'));
        copy(src.textContent.trim(), btn);
      });
    })(buttons[i]);
  }

  var cur = document.getElementById('copyCurrent');
  cur.addEventListener('click', function () { copy(location.origin, cur); });
})();
