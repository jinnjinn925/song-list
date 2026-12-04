const supabaseUrl = 'https://dgssybbbgnnygmccjltn.supabase.co';
const supabaseKey = 'sb_publishable_JNz1mi6gysaFjOa0A4I5ow_iDe3PQbd';
const supabaseClient = window.supabase.createClient(supabaseUrl, supabaseKey);

// ========================================
// 管理キーの端末記憶（localStorage）
// レパートリー管理画面（shinki/add.js）とキー・形式を共通化している
// キー: 'songlist.management.credentials'
// 形式: JSON { streamerId: String, managementKey: String}
// ========================================

const CREDENTIALS_STORAGE_KEY = 'songlist.management.credentials';

function loadStoredCredentials() {
try {
const raw = localStorage.getItem(CREDENTIALS_STORAGE_KEY);
if (!raw) return null;
const parsed = JSON.parse(raw);
if (!parsed || typeof parsed!== 'object') return null;
return parsed;
} catch (e) {
return null;
}
}

function rememberCredentials(streamerId, managementKey) {
try {
if (!streamerId ||!managementKey) return;
localStorage.setItem(
CREDENTIALS_STORAGE_KEY,
JSON.stringify({ streamerId: String(streamerId), managementKey: managementKey})
);
} catch (e) {
// 保存できなくても本来の処理は続行する
}
}

function forgetStoredCredentials() {
try {
localStorage.removeItem(CREDENTIALS_STORAGE_KEY);
} catch (e) {
// 何もしない
}
}

// ========================================
// 色の輝度・コントラスト判定用ヘルパー
// ========================================

function hexToRgb(color) {
if (!color) return null;
const hex = String(color).trim().replace('#', '');
const full = hex.length === 3
? hex.split('').map(ch => ch + ch).join('')
: hex;
if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
return {
r: parseInt(full.slice(0, 2), 16),
g: parseInt(full.slice(2, 4), 16),
b: parseInt(full.slice(4, 6), 16)
};
}

// 公開ページ（app.js の isLightColor）と同じ式の単純輝度（0〜1）
function simpleLuminance(color) {
const rgb = hexToRgb(color);
if (!rgb) return null;
return 0.2126 * (rgb.r / 255) + 0.7152 * (rgb.g / 255) + 0.0722 * (rgb.b / 255);
}

function isLightColor(color) {
const lum = simpleLuminance(color);
return lum!== null && lum > 0.6;
}

// WCAG 相対輝度（コントラスト比の計算用）
function luminanceFromRgb(r, g, b) {
const toLinear = (v) => {
const c = v / 255;
return c <= 0.03928? c / 12.92: Math.pow((c + 0.055) / 1.055, 2.4);
};
return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function relativeLuminance(color) {
const rgb = hexToRgb(color);
if (!rgb) return null;
return luminanceFromRgb(rgb.r, rgb.g, rgb.b);
}

function contrastRatio(lum1, lum2) {
const lighter = Math.max(lum1, lum2);
const darker = Math.min(lum1, lum2);
return (lighter + 0.05) / (darker + 0.05);
}

document.addEventListener('DOMContentLoaded', async () => {
// 1. DOM要素の取得
const streamerIdInput = document.getElementById('streamer-id');
const managementKeyInput = document.getElementById('management-key');
const fontSelect = document.getElementById('font-family');
const themeInput = document.getElementById('theme-color');
const themeCodeInput = document.getElementById('theme-color-code');

// タイトル用（DBの title_color に対応）
const titleTextInput = document.getElementById('title-text-color') || document.getElementById('text-color');
const titleTextCodeInput = document.getElementById('title-text-color-code') || document.getElementById('text-color-code');

// アーティスト・曲名用（DBの artist_color に対応）
const artistTextInput = document.getElementById('artist-text-color');
const artistTextCodeInput = document.getElementById('artist-text-color-code');

const bgFileInput = document.getElementById('bg-file-input');
const bgUrlInput = document.getElementById('background-url');
const bgStatusEl = document.getElementById('bg-upload-status');
const removeBgBtn = document.getElementById('remove-bg-btn');
const previewArea = document.getElementById('preview-area');
const previewBg = document.getElementById('preview-bg');
const contrastWarningEl = document.getElementById('contrast-warning');
const form = document.getElementById('custom-form');
const messageEl = document.getElementById('status-message');

function setBgStatus(text) {
if (!bgStatusEl) return;
if (text) {
bgStatusEl.textContent = text;
bgStatusEl.style.display = 'block';
} else {
bgStatusEl.textContent = '';
bgStatusEl.style.display = 'none';
}
}

// ========================================
// 背景画像の平均輝度（読みにくさ警告用）
// ========================================

let bgLuminanceCache = { url: null, luminance: null};
let contrastCheckToken = 0;

function computeBackgroundLuminance(url) {
return new Promise((resolve) => {
if (!url) {
resolve(null);
return;
}
if (bgLuminanceCache.url === url && bgLuminanceCache.luminance!== null) {
resolve(bgLuminanceCache.luminance);
return;
}
const img = new Image();
img.crossOrigin = 'anonymous';
img.onload = () => {
try {
const size = 24;
const canvas = document.createElement('canvas');
canvas.width = size;
canvas.height = size;
const ctx = canvas.getContext('2d');
ctx.drawImage(img, 0, 0, size, size);
const data = ctx.getImageData(0, 0, size, size).data;
let r = 0, g = 0, b = 0, count = 0;
for (let i = 0; i < data.length; i += 4) {
r += data[i];
g += data[i + 1];
b += data[i + 2];
count++;
}
if (!count) {
resolve(null);
return;
}
const lum = luminanceFromRgb(r / count, g / count, b / count);
bgLuminanceCache = { url: url, luminance: lum};
resolve(lum);
} catch (e) {
// CORS等で画素を読めない場合は判定不能として警告を出さない
resolve(null);
}
};
img.onerror = () => resolve(null);
img.src = url;
});
}

// 背景に対して文字色が読みにくくないかチェックし、警告文を出す（保存はブロックしない）
async function updateContrastWarning() {
if (!contrastWarningEl) return;
const token = ++contrastCheckToken;

const url = bgUrlInput && bgUrlInput.value.trim()? bgUrlInput.value.trim(): '';
let bgLum;
if (url) {
bgLum = await computeBackgroundLuminance(url);
if (token!== contrastCheckToken) return; // 途中で条件が変わった
if (bgLum === null) {
contrastWarningEl.style.display = 'none';
return;
}
} else {
// 背景画像が無い場合は公開ページのデフォルト背景（#f8f8f8）で判定
bgLum = luminanceFromRgb(0xf8, 0xf8, 0xf8);
}

const messages = [];
const check = (label, input) => {
if (!input) return;
const lum = relativeLuminance(input.value);
if (lum === null) return;
const ratio = contrastRatio(lum, bgLum);
if (ratio < 2.0) {
messages.push(`「${label}」が背景に対して読みにくいかもしれません（コントラスト比 約${ratio.toFixed(1)}：1）。`);
}
};
check('タイトル文字色', titleTextInput);
check('曲リスト・アーティスト文字色', artistTextInput);

if (messages.length) {
contrastWarningEl.textContent = '⚠ ' + messages.join(' ');
contrastWarningEl.style.display = 'block';
} else {
contrastWarningEl.style.display = 'none';
}
}

// 2. プレビューのリアルタイム反映処理（公開ページ風プレビュー）
function updatePreview() {
if (!previewArea) return;

if (fontSelect) previewArea.style.fontFamily = fontSelect.value;
if (themeInput) previewArea.style.setProperty('--pv-theme', themeInput.value);
if (titleTextInput) previewArea.style.setProperty('--pv-title', titleTextInput.value);
if (artistTextInput) previewArea.style.setProperty('--pv-artist', artistTextInput.value);

// 背景画像
if (previewBg) {
if (bgUrlInput && bgUrlInput.value.trim()) {
previewBg.style.backgroundImage = `url('${bgUrlInput.value.trim()}')`;
} else {
previewBg.style.backgroundImage = 'none';
}
}

// 公開ページと同じく、明るい文字色のときはパネル側を暗くする見た目に切り替える
const artistOrTitle = (artistTextInput && artistTextInput.value) || (titleTextInput && titleTextInput.value);
previewArea.classList.toggle('pv-light-text', isLightColor(artistOrTitle));
previewArea.classList.toggle('pv-light-theme', themeInput? isLightColor(themeInput.value): false);

updateContrastWarning();
}

// 3. 同期用ヘルパー関数
function syncThemeColor(color) {
if (themeInput) themeInput.value = color;
if (themeCodeInput) themeCodeInput.value = color;
updatePreview();
}

function syncTitleTextColor(color) {
if (titleTextInput) titleTextInput.value = color;
if (titleTextCodeInput) titleTextCodeInput.value = color;
updatePreview();
}

function syncArtistTextColor(color) {
if (artistTextInput) artistTextInput.value = color;
if (artistTextCodeInput) artistTextCodeInput.value = color;
updatePreview();
}

// イベントリスナーのセット
if (themeInput) themeInput.addEventListener('input', (e) => syncThemeColor(e.target.value));
if (themeCodeInput) themeCodeInput.addEventListener('input', (e) => syncThemeColor(e.target.value));

if (titleTextInput) titleTextInput.addEventListener('input', (e) => syncTitleTextColor(e.target.value));
if (titleTextCodeInput) titleTextCodeInput.addEventListener('input', (e) => syncTitleTextColor(e.target.value));
if (artistTextInput) artistTextInput.addEventListener('input', (e) => syncArtistTextColor(e.target.value));
if (artistTextCodeInput) artistTextCodeInput.addEventListener('input', (e) => syncArtistTextColor(e.target.value));

if (fontSelect) fontSelect.addEventListener('change', updatePreview);

// プリセットチップのクリック処理
document.querySelectorAll('.color-chip').forEach(chip => {
chip.addEventListener('click', () => {
const target = chip.dataset.target;
const color = chip.dataset.color;
if (target === 'theme') syncThemeColor(color);
if (target === 'title-text' || target === 'text') syncTitleTextColor(color);
if (target === 'artist-text') syncArtistTextColor(color);
});
});

// カラープリセット（3色まとめて設定）のクリック処理
document.querySelectorAll('.preset-set-btn').forEach(btn => {
btn.addEventListener('click', () => {
if (btn.dataset.theme) syncThemeColor(btn.dataset.theme);
if (btn.dataset.title) syncTitleTextColor(btn.dataset.title);
if (btn.dataset.artist) syncArtistTextColor(btn.dataset.artist);
});
});

// 「この端末に記憶したキーを消す」ボタン
const forgetKeyBtn = document.getElementById('forget-key-btn');
if (forgetKeyBtn) {
forgetKeyBtn.addEventListener('click', () => {
forgetStoredCredentials();
if (managementKeyInput) managementKeyInput.value = '';
const note = document.getElementById('key-memory-note');
if (note) note.textContent = 'この端末に記憶した管理キーを消しました。';
});
}

// ========================================
// 背景画像のブラウザ側圧縮（長辺1600px・WebP化）
// ========================================

function formatBytes(bytes) {
if (bytes < 1024) return bytes + ' B';
if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB';
return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}

function blobToDataURL(blob) {
return new Promise((resolve, reject) => {
const reader = new FileReader();
reader.onload = () => resolve(reader.result);
reader.onerror = (err) => reject(err);
reader.readAsDataURL(blob);
});
}

// 戻り値: { blob, fileName, compressed}
async function compressBackgroundImage(file) {
let source = null;
let width = 0;
let height = 0;

if (typeof createImageBitmap === 'function') {
try {
source = await createImageBitmap(file);
width = source.width;
height = source.height;
} catch (e) {
source = null;
}
}
if (!source) {
const objectUrl = URL.createObjectURL(file);
try {
source = await new Promise((resolve, reject) => {
const img = new Image();
img.onload = () => resolve(img);
img.onerror = (err) => reject(err);
img.src = objectUrl;
});
width = source.naturalWidth;
height = source.naturalHeight;
} finally {
URL.revokeObjectURL(objectUrl);
}
}

const maxEdge = 1600;
const scale = Math.min(1, maxEdge / Math.max(width, height));
const targetW = Math.max(1, Math.round(width * scale));
const targetH = Math.max(1, Math.round(height * scale));

const canvas = document.createElement('canvas');
canvas.width = targetW;
canvas.height = targetH;
const ctx = canvas.getContext('2d');
ctx.drawImage(source, 0, 0, targetW, targetH);
if (source && typeof source.close === 'function') source.close();

const baseName = (file.name || 'background').replace(/\.[^.]+$/, '') || 'background';

// WebP（quality 0.82）へ変換
let blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.82));
if (blob && blob.type === 'image/webp') {
// リサイズも不要で圧縮すると大きくなる場合は元のまま送る
if (scale === 1 && blob.size >= file.size) {
return { blob: file, fileName: file.name, compressed: false};
}
return { blob: blob, fileName: baseName + '.webp', compressed: true};
}

// WebP変換ができない環境: PNG（透過の可能性があるため）は元のまま、それ以外はJPEG化
if (file.type === 'image/png') {
return { blob: file, fileName: file.name, compressed: false};
}
blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
if (blob) {
if (scale === 1 && blob.size >= file.size) {
return { blob: file, fileName: file.name, compressed: false};
}
return { blob: blob, fileName: baseName + '.jpg', compressed: true};
}
return { blob: file, fileName: file.name, compressed: false};
}

// 4. 背景画像ファイルの Edge Function 経由アップロード処理（アップロード前にブラウザ側で圧縮する）
if (bgFileInput) {
bgFileInput.addEventListener('change', async (e) => {
const file = e.target.files[0];
if (!file) return;

const streamerId = streamerIdInput? streamerIdInput.value: null;
const managementKey = managementKeyInput? managementKeyInput.value.trim(): '';

if (!streamerId) {
alert('配信者IDが読み込まれていません。');
bgFileInput.value = '';
return;
}
if (!managementKey) {
alert('画像をアップロードするには、先に「管理キー」を入力してください。');
bgFileInput.value = ''; // ファイル選択をリセット
return;
}

try {
setBgStatus('画像を圧縮しています…');

const { blob, fileName, compressed} = await compressBackgroundImage(file);
const sizeNote = compressed
? `${formatBytes(file.size)} → ${formatBytes(blob.size)} に圧縮しました。`
: `元のサイズのままアップロードします（${formatBytes(file.size)}）。`;
setBgStatus(sizeNote + ' アップロード中…');

const base64Data = await blobToDataURL(blob);

const response = await fetch(`${supabaseUrl}/functions/v1/management`, {
method: 'POST',
headers: { 'Content-Type': 'application/json'},
body: JSON.stringify({
action: 'upload_background', // Edge側で判定するアクション
streamer_id: streamerId,
management_key: managementKey,
file_name: fileName,
file_data: base64Data
})
});

const result = await response.json();
if (!response.ok) throw new Error(result.error || '画像のアップロードに失敗しました。');

// アップロード成功したらPublic URLをインプットにセット
if (bgUrlInput) bgUrlInput.value = result.publicUrl;
updatePreview();
rememberCredentials(streamerId, managementKey);
setBgStatus(sizeNote + ' アップロードが完了しました。「デザイン設定を保存する」を押すと反映されます。');

// ※この時点ではまだ「デザイン設定を保存する」ボタンを押していないため、
// プレビュー＆URL保持状態になります（「保存する」を押すとDBに反映されます）

} catch (err) {
console.error('画像アップロードエラー:', err);
alert('画像のアップロードに失敗しました: ' + err.message);
setBgStatus('');
bgFileInput.value = '';
}
});
}

if (removeBgBtn) {
removeBgBtn.addEventListener('click', () => {
if (bgFileInput) bgFileInput.value = '';
if (bgUrlInput) bgUrlInput.value = '';
setBgStatus('');
updatePreview();
});
}

// 5. Supabaseから既存デザイン設定の取得
async function loadCurrentDesign(id) {
// DBのカラム名: title_color を指定
const { data, error} = await supabaseClient
.from('streamers')
.select('font_family, theme_color, title_color, artist_color, background_image, url_id')
.eq('id', id)
.maybeSingle();

if (error) {
console.error('デザイン取得エラー:', error);
return;
}

if (data) {
if (fontSelect && data.font_family) fontSelect.value = data.font_family;
if (data.theme_color) syncThemeColor(data.theme_color);
if (data.title_color) syncTitleTextColor(data.title_color);
if (data.artist_color) syncArtistTextColor(data.artist_color);
if (bgUrlInput && data.background_image) bgUrlInput.value = data.background_image;
const backToListLink = document.getElementById('back-to-list');
if (backToListLink && data.url_id) backToListLink.href = `../../index.html?streamer=${encodeURIComponent(data.url_id)}`;
updatePreview();
}
}

// 6. URLパラメータ取得 & 初期表示（端末に記憶した管理キーがあれば自動入力する）
const urlParams = new URLSearchParams(window.location.search);
const storedCredentials = loadStoredCredentials();
const streamerId = parseInt(urlParams.get('id'), 10)
|| (storedCredentials? parseInt(storedCredentials.streamerId, 10): NaN);

if (streamerId) {
if (streamerIdInput) streamerIdInput.value = streamerId;
// この端末に記憶した管理キーがあれば自動入力する（同じストリーマーの分だけ）
if (storedCredentials && storedCredentials.managementKey &&
String(storedCredentials.streamerId) === String(streamerId) &&
managementKeyInput) {
managementKeyInput.value = storedCredentials.managementKey;
}
await loadCurrentDesign(streamerId);
} else {
alert('URLに配信者ID (?id=) が指定されていません。');
}

// 7. 保存処理（Edge Function呼び出し）
if (form) {
form.addEventListener('submit', async (e) => {
e.preventDefault();

const managementKey = managementKeyInput? managementKeyInput.value.trim(): '';
if (!managementKey) {
alert('管理キーを入力してください。');
return;
}

const saveBtn = document.getElementById('save-design-btn');
if (saveBtn) saveBtn.disabled = true;
if (messageEl) messageEl.style.display = 'none';

try {
const response = await fetch(`${supabaseUrl}/functions/v1/management`, {
method: 'POST',
headers: { 'Content-Type': 'application/json'},
body: JSON.stringify({
action: 'update_design',
streamer_id: streamerId,
management_key: managementKey,
design: {
font_family: fontSelect? fontSelect.value: 'sans-serif',
theme_color: themeInput? themeInput.value: '#007bff',
title_color: titleTextInput? titleTextInput.value: '#333333', // ★ここも title_color に統一
artist_color: artistTextInput? artistTextInput.value: '#666666',
background_image: bgUrlInput? bgUrlInput.value.trim(): ''
}
})
});

const result = await response.json();
if (!response.ok) throw new Error(result.error || 'デザインの更新に失敗しました。');

// 管理キーが正常に使えたので、この端末に記憶する（レパートリー管理画面と共通）
rememberCredentials(streamerId, managementKey);

if (messageEl) {
messageEl.style.backgroundColor = '#d4edda';
messageEl.style.color = '#155724';
messageEl.textContent = 'デザイン設定を保存しました！';
messageEl.style.display = 'block';
}

} catch (err) {
console.error(err);
if (messageEl) {
messageEl.style.backgroundColor = '#f8d7da';
messageEl.style.color = '#721c24';
messageEl.textContent = 'エラー: ' + err.message;
messageEl.style.display = 'block';
}
} finally {
if (saveBtn) saveBtn.disabled = false;
}
});
}
});
