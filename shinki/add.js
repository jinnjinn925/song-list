const supabaseUrl =
    'https://dgssybbbgnnygmccjltn.supabase.co';

const supabaseKey =
    'sb_publishable_JNz1mi6gysaFjOa0A4I5ow_iDe3PQbd';

const supabaseClient =
    window.supabase.createClient(
        supabaseUrl,
        supabaseKey
    );

const FURIGANA_FUNCTION_URL =
    `${supabaseUrl}/functions/v1/furigana`;

let generatedRows = [];
let autoConfirmedRows = []; // 読みを自動確定し、確認画面に出さず登録対象に含める曲
let existingArtists = [];
let favoriteArtistNames = [];
let registeredSongsList = []; // 登録済み楽曲の一覧データ保持用
let lastInsertedIds = []; // 直近の登録で追加された streamer_songs のID（登録取り消し用）

// ========================================
// 管理キーの端末記憶（localStorage）
// ========================================

const CREDENTIALS_STORAGE_KEY = 'songlist.management.credentials';

function loadStoredCredentials() {
    try {
        const raw = localStorage.getItem(CREDENTIALS_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return null;
        return parsed;
    } catch (e) {
        return null;
    }
}

// 管理キーが正常に使えた操作の成功時に呼ぶ
function rememberCredentials() {
    try {
        const streamerId = document.getElementById('streamer-id').value;
        const managementKey = document.getElementById('management-key').value.trim();
        if (!streamerId || !managementKey) return;
        localStorage.setItem(
            CREDENTIALS_STORAGE_KEY,
            JSON.stringify({ streamerId: String(streamerId), managementKey: managementKey })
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

// DOM要素の取得
const favoriteArtistsSelected = document.getElementById('favorite-artists-selected');
const favoriteArtistSearch = document.getElementById('favorite-artist-search');
const favoriteArtistsList = document.getElementById('favorite-artists-list');
const saveFavoriteArtistsBtn = document.getElementById('save-favorite-artists-btn');
const favoriteArtistsMessage = document.getElementById('favorite-artists-message');

const inputBody = document.getElementById('input-body');
const previewBody = document.getElementById('preview-body');
const inputSection = document.getElementById('input-section');
const previewSection = document.getElementById('preview-section');
const message = document.getElementById('message');

const registeredBody = document.getElementById('registered-body');
const selectAllSongs = document.getElementById('select-all-songs');
const reloadSongsBtn = document.getElementById('reload-songs-btn');
const deleteSelectedBtn = document.getElementById('delete-selected-btn');
const saveRegisteredChangesBtn = document.getElementById('save-registered-changes-btn'); // 編集内容の一括保存ボタン
const registeredSearchInput = document.getElementById('registered-search');
const registeredSortSelect = document.getElementById('registered-sort');

// ========================================
// 文字列整形のヘルパー関数
// ========================================

function normalizeName(str) {
    if (!str) return '';
    return str.replace(/[\s\u3000]+/g, '').toLowerCase();
}

function formatName(str) {
    if (!str) return '';
    return str.replace(/[\s\u3000]+/g, ' ').trim();
}

// アーティスト名専用の整形関数
function formatArtistName(str) {
    if (!str) return '';
    const trimmed = str.trim();
    // ひらがな、カタカナ、漢字が含まれているか判定
    const hasJapanese = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FAF]/u.test(trimmed);
    
    if (hasJapanese) {
        // 日本語が含まれる場合はスペースをすべて削除
        return trimmed.replace(/[\s\u3000]+/g, '');
    } else {
        // アルファベット等の場合は連続するスペースを半角1つに整理して残す
        return trimmed.replace(/[\s\u3000]+/g, ' ');
    }
}

function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

// ========================================
// 読みの自動確定・重複判定のヘルパー
// ========================================

// ひらがな・カタカナ（長音符「ー」を含む）だけで構成されているか。
// 漢字・英字・数字・記号が1文字でも含まれれば false（確認画面に出す）。
// ※空白は読みに影響しないため、判定前に取り除く。
function isKanaOnly(str) {
    if (!str) return false;
    const s = String(str).replace(/[\s\u3000]+/g, '');
    if (!s) return false;
    return /^[\u3041-\u3096\u30A1-\u30FA\u30FC]+$/.test(s);
}

// 重複判定用のキー（既存の normalizeName の流儀に合わせる）
function duplicateKey(artist, title) {
    return normalizeName(artist) + '\u0000' + normalizeName(title);
}

// カタカナをひらがなに変換（読みで歌手検索するため）
function katakanaToHiragana(str) {
    if (!str) return '';
    return String(str).replace(/[\u30A1-\u30F6]/g, ch =>
        String.fromCharCode(ch.charCodeAt(0) - 0x60)
    );
}

// 読み検索用の正規化（歌手名の読み・検索クエリの両側に適用する）
// 外国名の表記ゆれを吸収する：「ゔぁ行」を「ば行」に寄せ、長音「ー」を除去する
// 例: 「ヴァウンディー」→「ばうんでぃ」（登録読み「ばうんでぃ」に一致させる）
function normalizeReadingForSearch(str) {
    if (!str) return '';
    let s = katakanaToHiragana(normalizeName(str));
    s = s.replace(/ゔぁ/g, 'ば')
         .replace(/ゔぃ/g, 'び')
         .replace(/ゔぇ/g, 'べ')
         .replace(/ゔぉ/g, 'ぼ')
         .replace(/ゔ/g, 'ぶ');
    return s.replace(/ー/g, '');
}

// 歌手が検索クエリに一致するか（名前そのもの＋読みの両方を見る）
function artistMatchesQuery(artist, query) {
    const q = normalizeName(query);
    if (!q) return false;

    if (normalizeName(artist.name).includes(q)) return true;

    const qReading = normalizeReadingForSearch(query);
    if (!qReading) return false;
    const readingKey = normalizeReadingForSearch(artist.artist_initial || '');
    return readingKey !== '' && readingKey.includes(qReading);
}

// ========================================
// アーティストデータ取得・管理
// ========================================

async function loadExistingArtists() {
    // PostgREST は1リクエスト最大1,000件しか返さないため、ページングして全件取得する
    const PAGE_SIZE = 1000;
    const allArtists = [];
    let from = 0;

    while (true) {
        const { data, error } = await supabaseClient
            .from('artists')
            .select(`id, name, artist_initial`)
            .order('name', { ascending: true })
            .order('id', { ascending: true })
            .range(from, from + PAGE_SIZE - 1);

        if (error) {
            console.error('アーティスト一覧の取得に失敗しました。', error);
            return;
        }

        const rows = data || [];
        allArtists.push(...rows);
        if (rows.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
    }

    existingArtists = allArtists;
}

function createArtistDatalist() {
    let datalist = document.getElementById('artist-list');
    if (datalist) datalist.remove();

    datalist = document.createElement('datalist');
    datalist.id = 'artist-list';

    existingArtists.forEach(artist => {
        const option = document.createElement('option');
        option.value = artist.name;
        datalist.appendChild(option);
    });

    document.body.appendChild(datalist);
}

// ========================================
// 歌手名サジェスト（読みでも検索できるカスタム候補リスト）
// ========================================

const artistSuggestBox = document.createElement('div');
artistSuggestBox.className = 'artist-suggest';
artistSuggestBox.style.display = 'none';
document.body.appendChild(artistSuggestBox);

let suggestTargetInput = null;
let suggestItems = [];
let suggestActiveIndex = -1;
let suppressSuggest = false; // 選択直後のイベントで候補が再表示されるのを防ぐ

// 歌手名そのものだけでなく、読み（artist_initial）でも候補を検索する
// 照合は artistMatchesQuery に共通化（DB検索モーダルと同じ判定・表記ゆれ吸収）
function findArtistMatches(query) {
    if (!normalizeName(query)) return [];
    return existingArtists.filter(artist => artistMatchesQuery(artist, query)).slice(0, 10);
}

function hideArtistSuggest() {
    artistSuggestBox.style.display = 'none';
    suggestTargetInput = null;
    suggestItems = [];
    suggestActiveIndex = -1;
}

function renderArtistSuggest() {
    artistSuggestBox.innerHTML = '';
    suggestItems.forEach((artist, index) => {
        const item = document.createElement('div');
        item.className = 'artist-suggest-item' + (index === suggestActiveIndex ? ' active' : '');

        const nameSpan = document.createElement('span');
        nameSpan.textContent = artist.name;
        item.appendChild(nameSpan);

        if (artist.artist_initial && normalizeName(artist.artist_initial) !== normalizeName(artist.name)) {
            const readingSpan = document.createElement('span');
            readingSpan.className = 'artist-suggest-reading';
            readingSpan.textContent = artist.artist_initial;
            item.appendChild(readingSpan);
        }

        // mousedown は blur より先に発火するので、ここで選択を確定させる
        item.addEventListener('mousedown', (e) => {
            e.preventDefault();
            selectArtistSuggest(artist);
        });
        artistSuggestBox.appendChild(item);
    });
}

function showArtistSuggest(input) {
    if (suppressSuggest) return;
    const matches = findArtistMatches(input.value);
    if (matches.length === 0) {
        hideArtistSuggest();
        return;
    }
    suggestTargetInput = input;
    suggestItems = matches;
    suggestActiveIndex = -1;
    renderArtistSuggest();

    const rect = input.getBoundingClientRect();
    artistSuggestBox.style.left = (rect.left + window.scrollX) + 'px';
    artistSuggestBox.style.top = (rect.bottom + window.scrollY) + 'px';
    artistSuggestBox.style.width = rect.width + 'px';
    artistSuggestBox.style.display = 'block';
}

function selectArtistSuggest(artist) {
    if (!suggestTargetInput || !artist) return;
    const input = suggestTargetInput;
    input.value = artist.name;
    hideArtistSuggest();

    suppressSuggest = true;
    // 既存の処理（同上プレースホルダー更新・曲名 datalist 更新）を動かすためイベントを発火
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.focus();
    setTimeout(() => { suppressSuggest = false; }, 200);
}

// 入力行・プレビュー行どちらの歌手欄にも効くよう、イベント委譲で処理する
document.addEventListener('input', (e) => {
    if (e.target.classList && e.target.classList.contains('row-artist')) {
        showArtistSuggest(e.target);
    }
});

document.addEventListener('focusin', (e) => {
    if (e.target.classList && e.target.classList.contains('row-artist')) {
        if (e.target.value.trim()) showArtistSuggest(e.target);
    }
});

document.addEventListener('focusout', (e) => {
    if (e.target.classList && e.target.classList.contains('row-artist')) {
        const target = e.target;
        setTimeout(() => {
            if (suggestTargetInput === target) hideArtistSuggest();
        }, 150);
    }
});

document.addEventListener('keydown', (e) => {
    if (!suggestTargetInput || artistSuggestBox.style.display === 'none') return;
    if (e.target !== suggestTargetInput) return;

    if (e.key === 'ArrowDown') {
        e.preventDefault();
        suggestActiveIndex = Math.min(suggestActiveIndex + 1, suggestItems.length - 1);
        renderArtistSuggest();
    } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        suggestActiveIndex = Math.max(suggestActiveIndex - 1, 0);
        renderArtistSuggest();
    } else if (e.key === 'Enter') {
        if (suggestActiveIndex >= 0 && suggestItems[suggestActiveIndex]) {
            e.preventDefault();
            selectArtistSuggest(suggestItems[suggestActiveIndex]);
        } else if (suggestItems.length === 1) {
            e.preventDefault();
            selectArtistSuggest(suggestItems[0]);
        }
    } else if (e.key === 'Escape') {
        hideArtistSuggest();
    }
});

document.addEventListener('mousedown', (e) => {
    if (artistSuggestBox.style.display === 'none') return;
    if (artistSuggestBox.contains(e.target)) return;
    if (e.target.classList && e.target.classList.contains('row-artist')) return;
    hideArtistSuggest();
});

// ========================================
// 好きなアーティスト表示関連
// ========================================

function renderFavoriteArtists() {
    if (!favoriteArtistsSelected) return;
    favoriteArtistsSelected.innerHTML = '';

    if (favoriteArtistNames.length === 0) {
        favoriteArtistsSelected.textContent = 'まだ選択されていません。';
        return;
    }

    favoriteArtistNames.forEach(artistName => {
        const chip = document.createElement('span');
        chip.className = 'favorite-chip';
        chip.textContent = artistName;
        favoriteArtistsSelected.appendChild(chip);
    });
}

function renderFavoriteArtistList() {
    if (!favoriteArtistsList) return;

    const searchText = favoriteArtistSearch ? favoriteArtistSearch.value.trim().toLowerCase() : '';
    favoriteArtistsList.innerHTML = '';

    const filteredArtists = existingArtists.filter(artist => {
        if (!searchText) return true;
        return artist.name.toLowerCase().includes(searchText);
    });

    if (filteredArtists.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'favorite-artist-item';
        empty.textContent = '該当するアーティストがありません。';
        favoriteArtistsList.appendChild(empty);
        return;
    }

    filteredArtists.forEach(artist => {
        const item = document.createElement('div');
        item.className = 'favorite-artist-item';
        item.textContent = artist.name;

        if (favoriteArtistNames.includes(artist.name)) {
            item.classList.add('selected');
        }

        item.addEventListener('click', () => {
            const index = favoriteArtistNames.indexOf(artist.name);
            if (index >= 0) {
                favoriteArtistNames.splice(index, 1);
            } else {
                favoriteArtistNames.push(artist.name);
            }
            renderFavoriteArtists();
            renderFavoriteArtistList();
        });

        favoriteArtistsList.appendChild(item);
    });
}

if (favoriteArtistSearch) {
    favoriteArtistSearch.addEventListener('input', renderFavoriteArtistList);
}

// ========================================
// プレースホルダーの動的更新（「同上」表示）
// ========================================

function updateArtistPlaceholders() {
    if (!inputBody) return;
    const rows = inputBody.querySelectorAll('tr');
    let currentArtist = '';

    rows.forEach(tr => {
        const artistInput = tr.querySelector('.row-artist');
        if (!artistInput) return;
        const val = formatName(artistInput.value);

        if (val) {
            currentArtist = val;
            artistInput.placeholder = 'アーティスト';
        } else {
            if (currentArtist) {
                artistInput.placeholder = `（同上: ${currentArtist}）`;
            } else {
                artistInput.placeholder = 'アーティスト';
            }
        }
    });
}

if (inputBody) {
    inputBody.addEventListener('input', (e) => {
        if (e.target.classList.contains('row-artist')) {
            updateArtistPlaceholders();
        }
    });
}

// ========================================
// 初期化
// ========================================

window.addEventListener('load', async () => {
    const urlParams = new URLSearchParams(window.location.search);
    const storedCredentials = loadStoredCredentials();
    const streamerId = urlParams.get('id') || (storedCredentials ? storedCredentials.streamerId : null);

    if (streamerId) {
        document.getElementById('streamer-id').value = streamerId;
    } else {
        alert('Streamer ID is missing from the URL.');
    }

    // 「リストに戻る」リンクに、この配信者のリストURL（?streamer=url_id）をセットする
    const backToListLink = document.getElementById('back-to-list');
    if (backToListLink && streamerId) {
        const { data: streamerRow } = await supabaseClient
            .from('streamers')
            .select('url_id')
            .eq('id', streamerId)
            .maybeSingle();
        if (streamerRow && streamerRow.url_id) {
            backToListLink.href = `../index.html?streamer=${encodeURIComponent(streamerRow.url_id)}`;
        }
    }

    // この端末に記憶した管理キーがあれば自動入力する（同じストリーマーの分だけ）
    if (storedCredentials && storedCredentials.managementKey &&
        String(storedCredentials.streamerId) === String(streamerId)) {
        document.getElementById('management-key').value = storedCredentials.managementKey;
    }

    await loadExistingArtists();
    createArtistDatalist();

    for (let i = 0; i < 1; i++) {
        addInputRow();
    }

    loadRegisteredSongs();
});

// 「この端末に記憶したキーを消す」ボタン
document.getElementById('forget-key-btn')?.addEventListener('click', () => {
    forgetStoredCredentials();
    document.getElementById('management-key').value = '';
    message.style.color = '';
    message.textContent = 'この端末に記憶した管理キーを消しました。';
});

function createStatusSelect(value = 'complete') {
    const select = document.createElement('select');
    select.className = 'row-complete';

    const optionComplete = document.createElement('option');
    optionComplete.value = 'complete';
    optionComplete.textContent = '最後まで';

    const optionPartial = document.createElement('option');
    optionPartial.value = 'partial';
    optionPartial.textContent = '途中まで';

    const optionPractice = document.createElement('option');
    optionPractice.value = 'practice';
    optionPractice.textContent = '練習中';

    select.appendChild(optionComplete);
    select.appendChild(optionPartial);
    select.appendChild(optionPractice);

    // complete(boolean / null) から select の value に変換対応
    if (value === true) select.value = 'complete';
    else if (value === false) select.value = 'practice';
    else if (value === 'complete' || value === 'partial' || value === 'practice') select.value = value;
    else select.value = 'partial';

    return select;
}

// ========================================
// 行追加
// ========================================

function addInputRow(artist = '', title = '', complete = 'complete', confident = false) {
    if (!inputBody) return;
    const tr = document.createElement('tr');

    const artistTd = document.createElement('td');
    const artistInput = document.createElement('input');
    artistInput.type = 'text';
    artistInput.className = 'row-artist';
    artistInput.placeholder = 'アーティスト';
    artistInput.value = artist;
    // 歌手名の補完はカスタムサジェスト（読みでも検索可能）で行うため datalist は使わない
    artistTd.appendChild(artistInput);

    const titleTd = document.createElement('td');
    const titleInput = document.createElement('input');
    titleInput.type = 'text';
    titleInput.className = 'row-title';
    titleInput.placeholder = '曲名';
    titleInput.value = title;

    const songListId = 'song-list-' + Date.now() + '-' + Math.random().toString(36).substring(2, 8);
    titleInput.setAttribute('list', songListId);

    const songDatalist = document.createElement('datalist');
    songDatalist.id = songListId;
    document.body.appendChild(songDatalist);
    titleTd.appendChild(titleInput);

    async function updateSongDatalist() {
        songDatalist.innerHTML = '';

        let targetArtist = formatName(artistInput.value);

        if (!targetArtist) {
            let prevTr = tr.previousElementSibling;
            while (prevTr) {
                const prevArtistInput = prevTr.querySelector('.row-artist');
                if (prevArtistInput && prevArtistInput.value.trim()) {
                    targetArtist = formatName(prevArtistInput.value);
                    break;
                }
                prevTr = prevTr.previousElementSibling;
            }
        }

        if (!targetArtist) return;

        const normArtist = normalizeName(targetArtist);
        const selectedArtist = existingArtists.find(
            item => normalizeName(item.name) === normArtist
        );

        if (!selectedArtist) return;

        const { data, error } = await supabaseClient
            .from('songs')
            .select(`id, title`)
            .eq('artist_id', selectedArtist.id)
            .order('title', { ascending: true });

        if (error) {
            console.error('曲一覧の取得に失敗しました。', error);
            return;
        }

        (data || []).forEach(song => {
            const option = document.createElement('option');
            option.value = song.title;
            songDatalist.appendChild(option);
        });
    }

    artistInput.addEventListener('change', updateSongDatalist);
    titleInput.addEventListener('focus', updateSongDatalist);

    const completeTd = document.createElement('td');
    completeTd.appendChild(createStatusSelect(complete));

    const confidentTd = document.createElement('td');
    confidentTd.className = 'checkbox-cell';
    const confidentInput = document.createElement('input');
    confidentInput.type = 'checkbox';
    confidentInput.className = 'row-confident';
    confidentInput.checked = confident;
    confidentTd.appendChild(confidentInput);

    const deleteTd = document.createElement('td');
    deleteTd.className = 'delete-cell';
    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.textContent = 'X';
    deleteButton.className = 'delete-button';
    deleteButton.addEventListener('click', () => {
        tr.remove();
        updateArtistPlaceholders();
        if (inputBody.children.length === 0) {
            addInputRow();
        }
    });
    deleteTd.appendChild(deleteButton);

    tr.appendChild(artistTd);
    tr.appendChild(titleTd);
    tr.appendChild(completeTd);
    tr.appendChild(confidentTd);
    tr.appendChild(deleteTd);

    inputBody.appendChild(tr);

    updateArtistPlaceholders();
}

// ========================================
// 入力行の集計 & 「同上」の自動補完
// ========================================

function collectInputRows() {
    const rows = document.querySelectorAll('#input-body tr');
    const result = [];
    let lastArtist = '';

    rows.forEach(tr => {
        let artist = formatArtistName(tr.querySelector('.row-artist').value);
        const title = formatName(tr.querySelector('.row-title').value);
        const complete = tr.querySelector('.row-complete').value;
        const confident = tr.querySelector('.row-confident').checked;

        if (!artist && !title) return;

        if (!artist && title) {
            artist = lastArtist;
        } else if (artist) {
            lastArtist = artist;
        }

        result.push({
            artist: artist,
            title: title,
            complete: complete,
            confident: confident
        });
    });

    return result;
}

// ========================================
// 読み仮名の自動生成
// ========================================

async function generateReadings(rows) {
    const results = [];

    for (const row of rows) {
        const artistName = row.artist;
        const titleName = row.title;

        if (!artistName || !titleName) continue;

        const normArtist = normalizeName(artistName);
        const existingArtist = existingArtists.find(
            artist => normalizeName(artist.name) === normArtist
        );

        let artistInitial = '';
        let titleInitial = '';
        let isNewArtist = false;
        let isNewSong = false;

        if (existingArtist) {
            artistInitial = existingArtist.artist_initial || '';

            const { data: existingSong, error: songError } = await supabaseClient
                .from('songs')
                .select('id, title, title_initial')
                .eq('artist_id', existingArtist.id)
                .eq('title', titleName)
                .maybeSingle();

            if (songError) {
                console.error('既存曲の取得に失敗しました。', songError);
                throw songError;
            }

            if (existingSong) {
                titleInitial = existingSong.title_initial || '';
            } else {
                isNewSong = true;
            }
        } else {
            isNewArtist = true;
            isNewSong = true;
        }

        if (isNewArtist || isNewSong) {
            const response = await fetch(FURIGANA_FUNCTION_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    artist: isNewArtist ? artistName : '',
                    title: isNewSong ? titleName : ''
                })
            });

            if (!response.ok) {
                throw new Error(`ひらがな生成に失敗しました (${response.status})`);
            }

            const data = await response.json();
            if (isNewArtist) artistInitial = data.artist_initial || '';
            if (isNewSong) titleInitial = data.title_initial || '';
        }

        results.push({
            artist: artistName,
            title: titleName,
            complete: row.complete,
            confident: row.confident,
            isNewArtist: isNewArtist,
            isNewSong: isNewSong,
            reading: {
                artist_initial: artistInitial,
                title_initial: titleInitial
            }
        });
    }

    return results;
}

// ========================================
// プレビュー表示・登録処理
// ========================================

function createPreviewRow(row, reading) {
    const tr = document.createElement('tr');

    const artistTd = document.createElement('td');
    const artistInput = document.createElement('input');
    artistInput.type = 'text';
    artistInput.className = 'row-artist';
    artistInput.value = row.artist;
    artistTd.appendChild(artistInput);

    const artistInitialTd = document.createElement('td');
    const artistInitialInput = document.createElement('input');
    artistInitialInput.type = 'text';
    artistInitialInput.className = 'row-artist-initial';
    artistInitialInput.value = reading.artist_initial || '';
    artistInitialTd.appendChild(artistInitialInput);

    const titleTd = document.createElement('td');
    const titleInput = document.createElement('input');
    titleInput.type = 'text';
    titleInput.className = 'row-title';
    titleInput.value = row.title;
    titleTd.appendChild(titleInput);

    const titleInitialTd = document.createElement('td');
    const titleInitialInput = document.createElement('input');
    titleInitialInput.type = 'text';
    titleInitialInput.className = 'row-title-initial';
    titleInitialInput.value = reading.title_initial || '';
    titleInitialTd.appendChild(titleInitialInput);

    const completeTd = document.createElement('td');
    completeTd.appendChild(createStatusSelect(row.complete));

    const confidentTd = document.createElement('td');
    confidentTd.className = 'checkbox-cell';
    const confidentInput = document.createElement('input');
    confidentInput.type = 'checkbox';
    confidentInput.className = 'row-confident';
    confidentInput.checked = row.confident;
    confidentTd.appendChild(confidentInput);

    const deleteTd = document.createElement('td');
    deleteTd.className = 'delete-cell';
    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.textContent = 'X';
    deleteButton.className = 'delete-button';
    deleteButton.addEventListener('click', () => tr.remove());
    deleteTd.appendChild(deleteButton);

    tr.appendChild(artistTd);
    tr.appendChild(artistInitialTd);
    tr.appendChild(titleTd);
    tr.appendChild(titleInitialTd);
    tr.appendChild(completeTd);
    tr.appendChild(confidentTd);
    tr.appendChild(deleteTd);

    // 重複している曲はバッジを表示し、送信対象から外す目印を付ける
    if (row.duplicateReason) {
        tr.classList.add('duplicate-row');
        tr.dataset.duplicate = row.duplicateReason;
        const badge = document.createElement('div');
        badge.className = 'duplicate-badge';
        badge.textContent = row.duplicateReason === 'registered'
            ? '登録済みのため除外されます'
            : '入力が重複しているため除外されます';
        titleTd.appendChild(badge);
    }

    previewBody.appendChild(tr);
}

// 行追加ボタンのデバウンス処理
let isAddingRow = false;

document.getElementById('add-row-btn')?.addEventListener('click', () => {
    if (isAddingRow) return;
    
    isAddingRow = true;
    addInputRow();
    
    const rows = inputBody.querySelectorAll('tr');
    if (rows.length > 0) {
        rows[rows.length - 1].scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    setTimeout(() => {
        isAddingRow = false;
    }, 250);
});

// 「まとめて登録する（読み仮名生成）」ボタン
document.getElementById('generate-btn')?.addEventListener('click', async () => {
    const rows = collectInputRows();

    if (!rows.length) {
        alert('1曲以上入力してください。');
        return;
    }

    const invalidRow = rows.find(row => !row.artist || !row.title);
    if (invalidRow) {
        alert('アーティスト名または曲名が入力されていません。1行目にはアーティスト名を入力してください。');
        return;
    }

    const button = document.getElementById('generate-btn');
    button.disabled = true;
    message.style.color = '';
    message.textContent = '読み仮名を生成しています...';

    try {
        generatedRows = await generateReadings(rows);

        // 重複判定（登録済み・入力内の重複）と、読みの自動確定の振り分け
        const registeredKeys = new Set(
            registeredSongsList.map(song => duplicateKey(song.artist, song.title))
        );
        const seenKeys = new Set();
        const previewItems = [];
        const duplicateItems = [];
        autoConfirmedRows = [];

        generatedRows.forEach(item => {
            const key = duplicateKey(item.artist, item.title);
            let reason = null;
            if (registeredKeys.has(key)) {
                reason = 'registered';
            } else if (seenKeys.has(key)) {
                reason = 'input';
            }
            seenKeys.add(key);
            item.duplicateReason = reason;

            if (reason) {
                // 重複曲は確認画面にバッジ付きで表示し、登録からは除外する
                duplicateItems.push(item);
                previewItems.push(item);
            } else if (isKanaOnly(item.title) && (!item.isNewArtist || isKanaOnly(item.artist))) {
                // 曲名がカナのみで、歌手の読みが確定している曲は読みを自動確定する。
                // 歌手の読みが確定しているのは「歌手名がカナのみ」の場合と、
                // 「既存歌手」の場合（読みはDBの artist_initial を使うため）。
                autoConfirmedRows.push(item);
            } else {
                previewItems.push(item);
            }
        });

        previewBody.innerHTML = '';
        previewItems.forEach(item => createPreviewRow(item, item.reading));

        inputSection.style.display = 'none';
        previewSection.style.display = 'block';
        message.style.color = 'green';
        let msg;
        if (previewItems.length === 0) {
            msg = '全曲の読みを自動確定しました。「この内容で一括登録する」を押して登録してください。';
        } else {
            msg = '読み仮名を生成しました。内容を確認してください。';
            if (autoConfirmedRows.length > 0) {
                msg += ' ' + autoConfirmedRows.length + '件は読みを自動確定しました（確認画面には表示されません）。';
            }
        }
        if (duplicateItems.length > 0) {
            const names = duplicateItems.map(item => '「' + item.title + '」').join('、');
            msg += ' 重複のため' + duplicateItems.length + '件を除外します：' + names;
        }
        message.textContent = msg;
        window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
        console.error(error);
        message.style.color = 'red';
        message.textContent = '読み仮名の生成に失敗しました: ' + error.message;
    } finally {
        button.disabled = false;
    }
});

// 「入力に戻る」ボタン
document.getElementById('back-btn')?.addEventListener('click', () => {
    inputSection.style.display = 'block';
    previewSection.style.display = 'none';
    autoConfirmedRows = [];
    message.style.color = '';
    message.textContent = '';
    window.scrollTo({ top: 0, behavior: 'smooth' });
});

// 「この内容で一括登録する」ボタン
document.getElementById('submit-all-btn')?.addEventListener('click', async () => {
    const streamerId = parseInt(document.getElementById('streamer-id').value, 10);
    if (!Number.isInteger(streamerId)) {
        alert('Streamer ID is invalid.');
        return;
    }

    const rows = document.querySelectorAll('#preview-body tr');
    const insertData = [];

    rows.forEach(tr => {
        if (tr.dataset.duplicate) return; // 重複として除外された行は送信しない
        const artist = formatName(tr.querySelector('.row-artist')?.value);
        const artistInitial = formatName(tr.querySelector('.row-artist-initial')?.value);
        const title = formatName(tr.querySelector('.row-title')?.value);
        const titleInitial = formatName(tr.querySelector('.row-title-initial')?.value);
        const completeValue = tr.querySelector('.row-complete')?.value || 'complete';
        const confident = tr.querySelector('.row-confident')?.checked || false;

        if (!artist || !title) return;

        let complete = null;
        if (completeValue === 'complete') complete = true;
        else if (completeValue === 'practice') complete = false;

        insertData.push({
            streamer_id: streamerId,
            artist: artist,
            artist_initial: artistInitial,
            title: title,
            title_initial: titleInitial,
            complete: complete,
            confident: confident
        });
    });

    // 読みを自動確定した曲（確認画面に出していない曲）も登録対象に含める
    autoConfirmedRows.forEach(item => {
        let autoComplete = null;
        if (item.complete === 'complete') autoComplete = true;
        else if (item.complete === 'practice') autoComplete = false;

        insertData.push({
            streamer_id: streamerId,
            artist: formatName(item.artist),
            artist_initial: formatName(item.reading ? item.reading.artist_initial : ''),
            title: formatName(item.title),
            title_initial: formatName(item.reading ? item.reading.title_initial : ''),
            complete: autoComplete,
            confident: item.confident
        });
    });

    if (!insertData.length) {
        alert('登録する曲がありません。');
        return;
    }

    const button = document.getElementById('submit-all-btn');
    const submitError = document.getElementById('submit-error');
    if (submitError) {
        submitError.textContent = '';
        submitError.style.color = '';
    }
    button.disabled = true;
    message.style.color = '';
    message.textContent = '登録中...';

    try {
        const managementKey = document.getElementById('management-key').value.trim();
        if (!managementKey) {
            if (submitError) submitError.textContent = '管理キーを入力してください。';
            alert('管理キーを入力してください。');
            return;
        }

        // 登録の取り消し用に、登録前の streamer_songs のID一覧を控えておく
        let idsBeforeInsert = new Set(registeredSongsList.map(song => song.id));
        try {
            const { data: currentRows } = await supabaseClient
                .from('streamer_songs')
                .select('id')
                .eq('streamer_id', streamerId);
            if (currentRows) {
                idsBeforeInsert = new Set(currentRows.map(row => row.id));
            }
        } catch (e) {
            // 取得できない場合は読み込み済みの一覧で代用する
        }

        const response = await fetch(`${supabaseUrl}/functions/v1/management`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                action: 'insert',
                streamer_id: streamerId,
                management_key: managementKey,
                songs: insertData
            })
        });

        const result = await response.json();
        if (!response.ok) {
            if (submitError) submitError.textContent = result.error || '曲の登録に失敗しました。';
            return;
        }

        if (submitError) {
            submitError.style.color = 'green';
            submitError.textContent = insertData.length + '曲を登録しました。';
        }
        message.style.color = 'green';
        message.textContent = insertData.length + ' 曲の登録が完了しました。';
        rememberCredentials();

        inputBody.innerHTML = '';
        previewBody.innerHTML = '';
        generatedRows = [];
        autoConfirmedRows = [];

        await loadExistingArtists();
        createArtistDatalist();
        renderFavoriteArtists();
        renderFavoriteArtistList();

        for (let i = 0; i < 1; i++) {
            addInputRow();
        }

        await loadRegisteredSongs();

        // 今回追加された行を特定し、「今の登録を取り消す」ボタンを出す
        lastInsertedIds = registeredSongsList
            .map(song => song.id)
            .filter(id => !idsBeforeInsert.has(id));
        const undoArea = document.getElementById('undo-insert-area');
        if (undoArea) {
            undoArea.style.display = lastInsertedIds.length > 0 ? 'block' : 'none';
        }

        inputSection.style.display = 'block';
        previewSection.style.display = 'none';
        window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
        console.error(error);
        message.style.color = 'red';
        message.textContent = '登録エラー: ' + error.message;
    } finally {
        button.disabled = false;
    }
});

// 「今の登録を取り消す」ボタン（このページを開いている間だけ有効）
document.getElementById('undo-insert-btn')?.addEventListener('click', async () => {
    if (!lastInsertedIds.length) return;

    const streamerId = parseInt(document.getElementById('streamer-id').value, 10);
    const managementKey = document.getElementById('management-key').value.trim();
    if (!managementKey) {
        alert('管理キーを入力してください。');
        return;
    }
    if (!confirm(lastInsertedIds.length + '曲の登録を取り消します。\n\nこの操作は元に戻せません。')) return;

    const undoBtn = document.getElementById('undo-insert-btn');
    undoBtn.disabled = true;
    message.style.color = '';
    message.textContent = '登録を取り消しています...';

    try {
        const response = await fetch(`${supabaseUrl}/functions/v1/management`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                action: 'delete',
                streamer_id: streamerId,
                management_key: managementKey,
                song_ids: lastInsertedIds
            })
        });

        const result = await response.json();
        if (!response.ok) throw new Error(result.error || '登録の取り消しに失敗しました。');

        const count = lastInsertedIds.length;
        lastInsertedIds = [];
        const undoArea = document.getElementById('undo-insert-area');
        if (undoArea) undoArea.style.display = 'none';

        message.style.color = 'green';
        message.textContent = count + '曲の登録を取り消しました。';
        await loadRegisteredSongs();
    } catch (error) {
        console.error(error);
        message.style.color = 'red';
        message.textContent = '登録の取り消しに失敗しました：' + error.message;
    } finally {
        undoBtn.disabled = false;
    }
});

// ========================================
// 登録済み曲一覧・削除・変更・管理キー設定
// ========================================

// 登録曲テーブルの描画関数
function renderRegisteredSongs() {
    if (!registeredBody) return;

    let filtered = [...registeredSongsList];

    const query = registeredSearchInput ? registeredSearchInput.value.trim().toLowerCase() : '';
    if (query) {
        filtered = filtered.filter(song =>
            song.artist.toLowerCase().includes(query) ||
            song.title.toLowerCase().includes(query) ||
            (song.artist_initial && song.artist_initial.toLowerCase().includes(query)) ||
            (song.title_initial && song.title_initial.toLowerCase().includes(query))
        );
    }

    const sortVal = registeredSortSelect ? registeredSortSelect.value : 'artist';
    filtered.sort((a, b) => {
        if (sortVal === 'artist') {
            const aKey = a.artist_initial || a.artist;
            const bKey = b.artist_initial || b.artist;
            return aKey.localeCompare(bKey, 'ja');
        } else if (sortVal === 'title') {
            const aKey = a.title_initial || a.title;
            const bKey = b.title_initial || b.title;
            return aKey.localeCompare(bKey, 'ja');
        }
        return 0;
    });

    if (filtered.length === 0) {
        registeredBody.innerHTML = '<tr><td colspan="5">該当する曲がありません。</td></tr>';
        return;
    }

    registeredBody.innerHTML = '';
    filtered.forEach(song => {
        const tr = document.createElement('tr');

        // 1. チェックボックス
        const selectTd = document.createElement('td');
        selectTd.innerHTML = `<input type="checkbox" class="registered-song-checkbox" data-id="${song.id}">`;
        tr.appendChild(selectTd);

        // 2. アーティスト
        const artistTd = document.createElement('td');
        artistTd.textContent = song.artist;
        tr.appendChild(artistTd);

        // 3. 曲名
        const titleTd = document.createElement('td');
        titleTd.textContent = song.title;
        tr.appendChild(titleTd);

        // 4. 歌える状態（完成度）選択ドロップダウン
        const completeTd = document.createElement('td');
        const selectStatus = createStatusSelect(song.complete);
        selectStatus.className = 'registered-complete-select';
        selectStatus.dataset.id = song.id;
        completeTd.appendChild(selectStatus);
        tr.appendChild(completeTd);

        // 5. 自信チェックボックス
        const confidentTd = document.createElement('td');
        confidentTd.className = 'checkbox-cell';
        const confidentInput = document.createElement('input');
        confidentInput.type = 'checkbox';
        confidentInput.className = 'registered-confident-checkbox';
        confidentInput.dataset.id = song.id;
        confidentInput.checked = song.confident;
        confidentTd.appendChild(confidentInput);
        tr.appendChild(confidentTd);

        registeredBody.appendChild(tr);
    });
}

async function loadRegisteredSongs() {
    const streamerId = parseInt(document.getElementById('streamer-id').value, 10);
    if (!Number.isInteger(streamerId)) return;

    if (registeredBody) {
        registeredBody.innerHTML = '<tr><td colspan="5">読み込み中...</td></tr>';
    }

    const { data: streamerSongs, error } = await supabaseClient
        .from('streamer_songs')
        .select(`
            id,
            complete,
            confident,
            song:songs(
                id,
                title,
                title_initial,
                artist:artists(
                    id,
                    name,
                    artist_initial
                )
            )
        `)
        .eq('streamer_id', streamerId);

    if (error) {
        console.error(error);
        if (registeredBody) {
            registeredBody.innerHTML = '<tr><td colspan="5">曲一覧の取得に失敗しました。</td></tr>';
        }
        if (message) {
            message.style.color = 'red';
            message.textContent = '曲一覧の取得に失敗しました：' + error.message;
        }
        return;
    }

    const { data: streamerData } = await supabaseClient
        .from('streamers')
        .select('favorite_artists')
        .eq('id', streamerId)
        .maybeSingle();

    const currentFavoriteArtists = streamerData?.favorite_artists || [];

    registeredSongsList = (streamerSongs || [])
        .filter(row => row.song && row.song.artist)
        .map(row => ({
            id: row.id,
            artist: row.song.artist.name,
            artist_initial: row.song.artist.artist_initial,
            title: row.song.title,
            title_initial: row.song.title_initial,
            complete: row.complete,
            confident: row.confident,
            song_id: row.song.id
        }));

    renderRegisteredSongs();

    if (registeredSearchInput) registeredSearchInput.oninput = renderRegisteredSongs;
    if (registeredSortSelect) registeredSortSelect.onchange = renderRegisteredSongs;
    if (selectAllSongs) selectAllSongs.checked = false;

    renderFavoriteArtistCheckboxes(registeredSongsList, currentFavoriteArtists);
}

if (selectAllSongs) {
    selectAllSongs.addEventListener('change', () => {
        const checkboxes = registeredBody.querySelectorAll('.registered-song-checkbox');
        checkboxes.forEach(cb => cb.checked = selectAllSongs.checked);
    });
}

if (reloadSongsBtn) {
    reloadSongsBtn.addEventListener('click', async () => {
        await loadRegisteredSongs();
    });
}

// 選択曲の削除処理
if (deleteSelectedBtn) {
    deleteSelectedBtn.addEventListener('click', async () => {
        const selected = Array.from(registeredBody.querySelectorAll('.registered-song-checkbox:checked'));
        if (selected.length === 0) {
            alert('削除する曲を選択してください。');
            return;
        }

        const ids = selected.map(cb => parseInt(cb.dataset.id, 10));
        if (!confirm(`${ids.length}曲を削除します。\n\nこの操作は元に戻せません。`)) return;

        deleteSelectedBtn.disabled = true;
        message.style.color = '';
        message.textContent = '削除しています...';

        try {
            const managementKey = document.getElementById('management-key').value.trim();
            if (!managementKey) throw new Error('管理キーを入力してください。');

            const streamerId = document.getElementById('streamer-id').value;
            const response = await fetch(`${supabaseUrl}/functions/v1/management`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'delete',
                    streamer_id: Number(streamerId),
                    management_key: managementKey,
                    song_ids: ids
                })
            });

            const result = await response.json();
            if (!response.ok) throw new Error(result.error || '曲の削除に失敗しました。');

            message.style.color = 'green';
            message.textContent = `${ids.length}曲を削除しました。`;
            rememberCredentials();
            await loadRegisteredSongs();
        } catch (error) {
            console.error(error);
            message.style.color = 'red';
            message.textContent = '削除に失敗しました：' + error.message;
        } finally {
            deleteSelectedBtn.disabled = false;
        }
    });
}

// 登録曲の「歌える状態」・「自信あり」の一括保存処理（単一化）
if (saveRegisteredChangesBtn) {
    saveRegisteredChangesBtn.addEventListener('click', async () => {
        if (saveRegisteredChangesBtn.disabled) return;

        const streamerId = parseInt(document.getElementById('streamer-id').value, 10);
        const managementKey = document.getElementById('management-key').value.trim();

        if (!managementKey) {
            alert('管理キーを入力してください。');
            return;
        }

        const songUpdates = [];
        const rows = registeredBody.querySelectorAll('tr');

        rows.forEach(tr => {
            const selectComp = tr.querySelector('.registered-complete-select');
            const checkConf = tr.querySelector('.registered-confident-checkbox');

            if (selectComp && checkConf) {
                const songId = parseInt(selectComp.dataset.id, 10);
                const completeVal = selectComp.value;
                let complete = null;
                if (completeVal === 'complete') complete = true;
                else if (completeVal === 'practice') complete = false;

                songUpdates.push({
                    id: songId,
                    complete: complete,
                    confident: checkConf.checked
                });
            }
        });

        if (songUpdates.length === 0) {
            alert('更新対象の曲がありません。');
            return;
        }

        saveRegisteredChangesBtn.disabled = true;
        const originalText = saveRegisteredChangesBtn.textContent;
        saveRegisteredChangesBtn.textContent = '保存中...';
        
        message.style.color = '';
        message.textContent = '変更を保存しています...';

        try {
            const res = await fetch(`${supabaseUrl}/functions/v1/management`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'update_favorites_and_confident',
                    streamer_id: streamerId,
                    management_key: managementKey,
                    song_updates: songUpdates
                })
            });

            const data = await res.json();
            if (!res.ok) throw new Error(data.error || '更新に失敗しました。');

            message.style.color = 'green';
            message.textContent = '歌える状態・自信曲の変更を保存しました。';
            rememberCredentials();
            await loadRegisteredSongs();
        } catch (err) {
            console.error(err);
            message.style.color = 'red';
            message.textContent = '保存エラー: ' + err.message;
        } finally {
            saveRegisteredChangesBtn.disabled = false;
            saveRegisteredChangesBtn.textContent = originalText || '変更を保存';
        }
    });
}

// ========================================
// 管理キー再設定
// ========================================

const showResetBtn = document.getElementById('show-reset-btn');
const resetForm = document.getElementById('reset-form');
const resetManagementKeyBtn = document.getElementById('reset-management-key-btn');

if (showResetBtn) {
    showResetBtn.addEventListener('click', () => {
        resetForm.style.display = resetForm.style.display === 'none' ? 'block' : 'none';
    });
}

if (resetManagementKeyBtn) {
    resetManagementKeyBtn.addEventListener('click', async () => {
        const streamerId = parseInt(document.getElementById('streamer-id').value, 10);
        const resetKey = document.getElementById('reset-key').value.trim();
        const newKey = document.getElementById('new-management-key').value.trim();
        const confirmKey = document.getElementById('new-management-key-confirm').value.trim();
        const resetMessage = document.getElementById('reset-message');

        resetMessage.textContent = '';

        if (!resetKey) {
            resetMessage.textContent = '再設定コードを入力してください。';
            return;
        }
        if (!newKey) {
            resetMessage.textContent = '新しい管理キーを入力してください。';
            return;
        }
        if (newKey !== confirmKey) {
            resetMessage.textContent = '新しい管理キーが一致していません。';
            return;
        }
        if (newKey.length < 8) {
            resetMessage.textContent = '管理キーは8文字以上にしてください。';
            return;
        }

        resetManagementKeyBtn.disabled = true;
        resetMessage.textContent = '再設定しています……';

        try {
            const response = await fetch(`${supabaseUrl}/functions/v1/management`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'reset',
                    streamer_id: Number(streamerId),
                    reset_key: resetKey,
                    new_management_key: newKey
                })
            });

            const data = await response.json();
            if (!response.ok) throw new Error(data?.error || '管理キーの再設定に失敗しました。');

            resetMessage.style.color = 'green';
            resetMessage.textContent = '管理キーを再設定しました。新しい管理キーを使ってください。';

            document.getElementById('management-key').value = newKey;
            rememberCredentials();
            document.getElementById('reset-key').value = '';
            document.getElementById('new-management-key').value = '';
            document.getElementById('new-management-key-confirm').value = '';
        } catch (error) {
            console.error(error);
            resetMessage.style.color = 'crimson';
            resetMessage.textContent = error.message;
        } finally {
            resetManagementKeyBtn.disabled = false;
        }
    });
}

// ========================================
// 定番歌手の保存処理
// ========================================

function renderFavoriteArtistCheckboxes(registeredSongs, currentFavoriteArtists = []) {
    const container = document.getElementById('favorite-artist-checkboxes');
    if (!container) return;

    const artists = Array.from(new Set(registeredSongs.map(s => s.artist).filter(Boolean))).sort();

    if (artists.length === 0) {
        container.innerHTML = '<span style="color: #999;">登録済みのアーティストがありません。</span>';
        return;
    }

    container.innerHTML = '';
    artists.forEach(artist => {
        const label = document.createElement('label');
        label.className = 'artist-checkbox-item';

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.name = 'favorite-artist-select';
        checkbox.value = artist;

        if (currentFavoriteArtists.includes(artist)) {
            checkbox.checked = true;
        }

        label.appendChild(checkbox);
        label.appendChild(document.createTextNode(artist));
        container.appendChild(label);
    });
}

document.getElementById('update-favorites-btn')?.addEventListener('click', async () => {
    const streamerId = parseInt(document.getElementById('streamer-id').value, 10);
    const managementKey = document.getElementById('management-key').value.trim();

    if (!managementKey) {
        alert('管理キーを入力してください');
        return;
    }

    const favoriteArtists = Array.from(
        document.querySelectorAll('input[name="favorite-artist-select"]:checked')
    ).map(cb => cb.value);

    try {
        const res = await fetch(`${supabaseUrl}/functions/v1/management`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                action: 'update_favorites_and_confident',
                streamer_id: streamerId,
                management_key: managementKey,
                favorite_artists: favoriteArtists
            })
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || '更新に失敗しました');

        rememberCredentials();
        alert('定番歌手を保存しました');
    } catch (err) {
        console.error(err);
        alert(err.message);
    }
});





// ========================================
// DB曲検索 & モーダル追加機能
// ========================================

const dbSearchModal = document.getElementById('db-search-modal');
const openDbModalBtn = document.getElementById('open-db-search-modal-btn');
const closeDbModalBtn = document.getElementById('close-db-search-modal-btn');
const closeDbModalSubBtn = document.getElementById('close-modal-sub-btn');
const dbArtistSearchInput = document.getElementById('db-artist-search-input');
const dbTitleSearchInput = document.getElementById('db-title-search-input');
const dbTitleSearchExecuteBtn = document.getElementById('db-title-search-execute-btn');
const dbSearchExecuteBtn = document.getElementById('db-search-execute-btn');
const dbSearchResultsBody = document.getElementById('db-search-results-body');
const dbSelectAllCheckbox = document.getElementById('db-select-all-checkbox');
const addSelectedDbSongsBtn = document.getElementById('add-selected-db-songs-btn');
const dbSearchNote = document.getElementById('db-search-note');

let currentSearchedArtistName = '';

// 登録済み曲の song_id 集合（DB検索結果から登録済みを除外する判定用）
function getRegisteredSongIdSet() {
    return new Set(
        registeredSongsList
            .map(song => song.song_id)
            .filter(id => id !== null && id !== undefined)
    );
}

// 検索結果から登録済みの曲を取り除き、除外した件数と一緒に返す
function excludeRegisteredDbSongs(songs) {
    const registeredIds = getRegisteredSongIdSet();
    const visible = songs.filter(song => !registeredIds.has(song.id));
    return { visible: visible, excludedCount: songs.length - visible.length };
}

// 登録済みを除外したことを知らせる注記の表示・非表示
function updateDbSearchNote(excludedCount) {
    if (!dbSearchNote) return;
    if (excludedCount > 0) {
        dbSearchNote.textContent = '登録済みの曲は表示していません。';
        dbSearchNote.style.display = 'block';
    } else {
        dbSearchNote.textContent = '';
        dbSearchNote.style.display = 'none';
    }
}

// モーダル開閉
if (openDbModalBtn) {
    openDbModalBtn.addEventListener('click', () => {
        dbSearchModal.style.display = 'flex';
        dbArtistSearchInput.focus();
    });
}

function closeModal() {
    if (dbSearchModal) dbSearchModal.style.display = 'none';
}

if (closeDbModalBtn) closeDbModalBtn.addEventListener('click', closeModal);
if (closeDbModalSubBtn) closeDbModalSubBtn.addEventListener('click', closeModal);

// 歌手名での検索処理
async function executeDbSearch() {
    const query = dbArtistSearchInput.value.trim();
    if (!query) {
        alert('歌手名を入力してください。');
        return;
    }

    dbSearchResultsBody.innerHTML = '<tr><td colspan="2" style="text-align: center;">検索中...</td></tr>';
    dbSelectAllCheckbox.checked = false;
    updateDbSearchNote(0);

    // 既存の artists からあいまい検索（名前だけでなく読みでも照合する）
    const matchedArtists = existingArtists.filter(a => artistMatchesQuery(a, query));

    if (matchedArtists.length === 0) {
        dbSearchResultsBody.innerHTML = '<tr><td colspan="2" style="text-align: center; color: #888;">該当する歌手が見つかりませんでした。</td></tr>';
        return;
    }

    const artistIds = matchedArtists.map(a => a.id);
    currentSearchedArtistName = matchedArtists[0].name; // 代表の歌手名としてセット

    const { data: songs, error } = await supabaseClient
        .from('songs')
        .select('id, title, title_initial, artist:artists(name, artist_initial)')
        .in('artist_id', artistIds)
        .order('title', { ascending: true });

    if (error) {
        console.error(error);
        dbSearchResultsBody.innerHTML = '<tr><td colspan="2" style="text-align: center; color: red;">検索エラーが発生しました。</td></tr>';
        return;
    }

    if (!songs || songs.length === 0) {
        dbSearchResultsBody.innerHTML = '<tr><td colspan="2" style="text-align: center; color: #888;">該当する曲が見つかりませんでした。</td></tr>';
        return;
    }

    // 登録済みの曲は結果に出さない
    const { visible, excludedCount } = excludeRegisteredDbSongs(songs);
    updateDbSearchNote(excludedCount);
    if (visible.length === 0) {
        dbSearchResultsBody.innerHTML = '<tr><td colspan="2" style="text-align: center; color: #888;">該当する曲はすべて登録済みです。</td></tr>';
        return;
    }

    renderDbSearchResults(visible, matchedArtists.length > 1);
}

// DB検索の結果一覧を描画する（歌手名検索・曲名検索で共用）
function renderDbSearchResults(songs, alwaysShowArtist) {
    dbSearchResultsBody.innerHTML = '';
    songs.forEach(song => {
        const tr = document.createElement('tr');

        const selectTd = document.createElement('td');
        selectTd.className = 'checkbox-cell';
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'db-song-checkbox';
        checkbox.dataset.songId = song.id;
        checkbox.dataset.artist = song.artist ? song.artist.name : currentSearchedArtistName;
        checkbox.dataset.artistInitial = song.artist ? (song.artist.artist_initial || '') : '';
        checkbox.dataset.title = song.title;
        checkbox.dataset.titleInitial = song.title_initial || '';
        selectTd.appendChild(checkbox);

        const titleTd = document.createElement('td');
        titleTd.textContent = song.title + (alwaysShowArtist && song.artist ? ` (${song.artist.name})` : '');

        tr.appendChild(selectTd);
        tr.appendChild(titleTd);
        dbSearchResultsBody.appendChild(tr);
    });
}

// 曲名での検索処理（曲名の読み title_initial でも検索できる）
async function executeDbTitleSearch() {
    const query = dbTitleSearchInput.value.trim();
    if (!query) {
        alert('曲名を入力してください。');
        return;
    }

    dbSearchResultsBody.innerHTML = '<tr><td colspan="2" style="text-align: center;">検索中...</td></tr>';
    dbSelectAllCheckbox.checked = false;
    updateDbSearchNote(0);

    // LIKEパターンとして解釈される文字は検索語から取り除く
    const safeQuery = query.replace(/[%_\\]/g, '');
    const readingQuery = katakanaToHiragana(safeQuery);

    const selectColumns = 'id, title, title_initial, artist:artists(name, artist_initial)';
    const [titleRes, readingRes] = await Promise.all([
        supabaseClient.from('songs').select(selectColumns).ilike('title', `%${safeQuery}%`),
        supabaseClient.from('songs').select(selectColumns).ilike('title_initial', `%${readingQuery}%`)
    ]);

    if (titleRes.error || readingRes.error) {
        console.error(titleRes.error || readingRes.error);
        dbSearchResultsBody.innerHTML = '<tr><td colspan="2" style="text-align: center; color: red;">検索エラーが発生しました。</td></tr>';
        return;
    }

    const merged = new Map();
    [...(titleRes.data || []), ...(readingRes.data || [])].forEach(song => merged.set(song.id, song));
    const songs = [...merged.values()].sort((a, b) => a.title.localeCompare(b.title, 'ja'));

    if (songs.length === 0) {
        dbSearchResultsBody.innerHTML = '<tr><td colspan="2" style="text-align: center; color: #888;">該当する曲が見つかりませんでした。</td></tr>';
        return;
    }

    // 登録済みの曲は結果に出さない（song_id 単位で判定するので、他歌手の同名曲は残る）
    const { visible, excludedCount } = excludeRegisteredDbSongs(songs);
    updateDbSearchNote(excludedCount);
    if (visible.length === 0) {
        dbSearchResultsBody.innerHTML = '<tr><td colspan="2" style="text-align: center; color: #888;">該当する曲はすべて登録済みです。</td></tr>';
        return;
    }

    currentSearchedArtistName = '';
    renderDbSearchResults(visible, true);
}

if (dbTitleSearchExecuteBtn) {
    dbTitleSearchExecuteBtn.addEventListener('click', executeDbTitleSearch);
}

if (dbTitleSearchInput) {
    dbTitleSearchInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            executeDbTitleSearch();
        }
    });
}

if (dbSearchExecuteBtn) {
    dbSearchExecuteBtn.addEventListener('click', executeDbSearch);
}

if (dbArtistSearchInput) {
    dbArtistSearchInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            executeDbSearch();
        }
    });
}

// 全選択チェックボックス
if (dbSelectAllCheckbox) {
    dbSelectAllCheckbox.addEventListener('change', () => {
        const checkboxes = dbSearchResultsBody.querySelectorAll('.db-song-checkbox');
        checkboxes.forEach(cb => cb.checked = dbSelectAllCheckbox.checked);
    });
}

// 選択した曲をその場で登録する。
// マスタ収録曲は読みが確定しているため、入力欄・読み確認を経由せず、
// 通常の「まとめて登録する」と同じ管理Function（action: 'insert'）で登録する。
// ステータスの初期値は通常の新規入力行のデフォルトと同じ（最後まで／自信なし）。
if (addSelectedDbSongsBtn) {
    addSelectedDbSongsBtn.addEventListener('click', async () => {
        const selectedCheckboxes = dbSearchResultsBody.querySelectorAll('.db-song-checkbox:checked');
        if (selectedCheckboxes.length === 0) {
            alert('曲を選択してください。');
            return;
        }

        const streamerId = parseInt(document.getElementById('streamer-id').value, 10);
        if (!Number.isInteger(streamerId)) {
            alert('Streamer ID is invalid.');
            return;
        }

        const managementKey = document.getElementById('management-key').value.trim();
        if (!managementKey) {
            alert('管理キーを入力してください。');
            return;
        }

        const insertData = [];
        selectedCheckboxes.forEach((cb) => {
            insertData.push({
                streamer_id: streamerId,
                artist: cb.dataset.artist || '',
                artist_initial: cb.dataset.artistInitial || '',
                title: cb.dataset.title || '',
                title_initial: cb.dataset.titleInitial || '',
                complete: true,
                confident: false
            });
        });

        addSelectedDbSongsBtn.disabled = true;

        try {
            // 登録の取り消し用に、登録前の streamer_songs のID一覧を控えておく（通常登録と同じ方式）
            let idsBeforeInsert = new Set(registeredSongsList.map(song => song.id));
            try {
                const { data: currentRows } = await supabaseClient
                    .from('streamer_songs')
                    .select('id')
                    .eq('streamer_id', streamerId);
                if (currentRows) {
                    idsBeforeInsert = new Set(currentRows.map(row => row.id));
                }
            } catch (e) {
                // 取得できない場合は読み込み済みの一覧で代用する
            }

            const response = await fetch(`${supabaseUrl}/functions/v1/management`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'insert',
                    streamer_id: streamerId,
                    management_key: managementKey,
                    songs: insertData
                })
            });

            const result = await response.json();
            if (!response.ok) {
                alert(result.error || '曲の登録に失敗しました。');
                return;
            }

            rememberCredentials();
            await loadRegisteredSongs();

            // 今回追加された行を特定し、「今の登録を取り消す」対象に含める（通常登録と同じ仕組み）
            lastInsertedIds = registeredSongsList
                .map(song => song.id)
                .filter(id => !idsBeforeInsert.has(id));
            const undoArea = document.getElementById('undo-insert-area');
            if (undoArea) {
                undoArea.style.display = lastInsertedIds.length > 0 ? 'block' : 'none';
            }

            // 登録した曲を検索結果から取り除く（再検索時も登録済みとして結果に出ない）
            selectedCheckboxes.forEach((cb) => {
                const tr = cb.closest('tr');
                if (tr) tr.remove();
            });
            if (dbSelectAllCheckbox) dbSelectAllCheckbox.checked = false;
            if (dbSearchResultsBody.querySelectorAll('tr').length === 0) {
                dbSearchResultsBody.innerHTML = '<tr><td colspan="2" style="text-align: center; color: #888;">該当する曲はすべて登録済みです。</td></tr>';
            }

            closeModal();
            message.style.color = 'green';
            message.textContent = insertData.length + ' 曲の登録が完了しました。';
        } catch (error) {
            console.error(error);
            alert('登録エラー: ' + error.message);
        } finally {
            addSelectedDbSongsBtn.disabled = false;
        }
    });
}