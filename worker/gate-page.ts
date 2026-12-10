// 合言葉を入力する画面。サイト本体を読み込む前に出すので、これ1枚で完結させている
// （外の書体や画像は読み込まない）。

const MEEPLE =
  'M50 8C41 8 34 15 34 24c0 4 1 7 3 10C22 38 6 44 6 54c0 6 6 8 12 7 6-1 10-3 14-3-2 12-10 24-14 34h24c2-8 5-16 8-20 3 4 6 12 8 20h24c-4-10-12-22-14-34 4 0 8 2 14 3 6 1 12-1 12-7 0-10-16-16-31-20 2-3 3-6 3-10 0-9-7-16-16-16z';

/** error は、こちらで用意した決まった文だけを渡すこと（入力された文字は入れない）。 */
export function gatePage(error?: string): string {
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>ボードゲーム工房</title>
<style>
  * { box-sizing: border-box; }
  html { -webkit-text-size-adjust: 100%; }
  body {
    margin: 0;
    min-height: 100dvh;
    display: grid;
    place-items: center;
    padding: 24px 16px;
    background: #8a5a35;
    color: #2a2620;
    font-family: 'Hiragino Maru Gothic ProN', 'Hiragino Sans', 'Yu Gothic', 'Meiryo', sans-serif;
    font-size: 16px;
    line-height: 1.7;
  }
  .table {
    width: min(100%, 26rem);
    padding: 14px;
    border-radius: 26px;
    background: linear-gradient(#9c6a41, #7a4d2b);
    box-shadow: 0 18px 40px -12px rgba(0, 0, 0, 0.55);
  }
  .felt {
    padding: 28px 20px 24px;
    border-radius: 16px;
    background: #2f6d60;
    box-shadow: inset 0 2px 10px rgba(0, 0, 0, 0.35);
  }
  .card {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 26px 22px 22px;
    border-radius: 14px;
    background: #fffcf3;
    box-shadow: 0 1px 0 #d2c8b0, 0 3px 0 #c7bca2, 0 12px 20px -8px rgba(0, 0, 0, 0.45);
    text-align: center;
  }
  .meeples { display: flex; justify-content: center; gap: 6px; }
  .meeples svg { width: 34px; height: 34px; filter: drop-shadow(0 2px 1px rgba(0, 0, 0, 0.3)); }
  .meeples path { stroke: rgba(0, 0, 0, 0.4); stroke-width: 4; stroke-linejoin: round; paint-order: stroke; }
  h1 { margin: 0; font-size: 22px; line-height: 1.4; }
  p { margin: 0; font-size: 14px; color: #6a6254; text-wrap: balance; word-break: auto-phrase; }
  form { display: flex; flex-direction: column; gap: 10px; margin-top: 4px; text-align: left; }
  label { font-size: 13px; font-weight: 700; color: #6a6254; }
  input {
    width: 100%;
    height: 48px;
    padding: 0 14px;
    border: 2px solid #d2c8b0;
    border-radius: 10px;
    background: #fff;
    color: inherit;
    font: inherit;
    font-size: 18px;
  }
  input:focus-visible, button:focus-visible { outline: 3px solid #1d58c4; outline-offset: 2px; }
  button {
    height: 50px;
    border: 0;
    border-radius: 12px;
    background: #e8563a;
    color: #fff;
    font: inherit;
    font-size: 18px;
    font-weight: 700;
    cursor: pointer;
    box-shadow: 0 3px 0 #a8321c;
  }
  button:active { transform: translateY(3px); box-shadow: none; }
  button:disabled { opacity: 0.6; cursor: wait; }
  .error {
    padding: 8px 12px;
    border-radius: 8px;
    background: #fbe6e4;
    color: #b3261e;
    font-size: 14px;
    font-weight: 700;
    text-align: left;
  }
  .error:empty { display: none; }
</style>
</head>
<body>
<main class="table">
  <div class="felt">
    <div class="card">
      <div class="meeples" aria-hidden="true">
        <svg viewBox="0 0 100 100"><path fill="#d8483b" d="${MEEPLE}"/></svg>
        <svg viewBox="0 0 100 100"><path fill="#e3b021" d="${MEEPLE}"/></svg>
        <svg viewBox="0 0 100 100"><path fill="#2e7dd1" d="${MEEPLE}"/></svg>
      </div>
      <h1>ボードゲーム工房</h1>
      <p>仲間うちのサイトです。合言葉を入れてください。</p>
      <form id="enter" method="post" action="/api/enter">
        <label for="passphrase">合言葉</label>
        <input id="passphrase" name="passphrase" type="text" required maxlength="100"
          autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" autofocus>
        <div class="error" id="error" role="alert">${error ?? ''}</div>
        <button type="submit" id="go">入る</button>
      </form>
    </div>
  </div>
</main>
<script>
  // 送信はページを移らずに行い、成功したら同じ場所（# 以降も含めて）を開き直す
  var form = document.getElementById('enter');
  var error = document.getElementById('error');
  var go = document.getElementById('go');
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    go.disabled = true;
    error.textContent = '';
    fetch('/api/enter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passphrase: document.getElementById('passphrase').value })
    })
      .then(function (res) { return res.json().then(function (data) { return { ok: res.ok, data: data }; }); })
      .then(function (result) {
        if (result.ok) { location.reload(); return; }
        error.textContent = (result.data && result.data.error) || '入れませんでした。もう一度試してください。';
        go.disabled = false;
      })
      .catch(function () {
        error.textContent = '通信できませんでした。もう一度試してください。';
        go.disabled = false;
      });
  });
</script>
</body>
</html>`;
}
