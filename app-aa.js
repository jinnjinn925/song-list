// =========================
// Supabaseへの接続
// =========================

const supabaseUrl = 'https://dgssybbbgnnygmccjltn.supabase.co';
const supabaseKey = 'sb_publishable_JNz1mi6gysaFjOa0A4I5ow_iDe3PQbd';

// Supabase REST APIへの直接リクエスト（公式ライブラリは使わない）
async function supabaseFetch(path) {
    try {
        const response = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
            headers: {
                'apikey': supabaseKey,
                'Authorization': `Bearer ${supabaseKey}`
            }
        });
        if (!response.ok) {
            return { data: null, error: new Error(`HTTP ${response.status}`) };
        }
        return { data: await response.json(), error: null };
    } catch (e) {
        return { data: null, error: e };
    }
}


// =========================
// HTMLの要素を取得
// =========================

const list = document.getElementById('song-list');
const streamerName = document.getElementById('streamer-name');
const songCount = document.getElementById('song-count');
const modeMenu = document.getElementById('mode-menu');
const menuButton = document.getElementById('menu-button');
const currentMode = document.getElementById('current-mode');
const artistNav = document.getElementById('artist-nav');
const nav = document.getElementById('artist-nav');
const songSearch = document.getElementById('song-search');
const searchClear = document.getElementById('search-clear');

// 完成度タブボタン
const filterAll = document.getElementById('filter-all');
const filterComplete = document.getElementById('filter-complete');
const filterPartial = document.getElementById('filter-partial');
const filterPractice = document.getElementById('filter-practice');

// クイックフィルター（自信曲・お気に入り）用コンテナ
const favoriteArtistsContainer = document.getElementById('favorite-artists');


// =========================
// 50音
// =========================

const initials = [
    '一覧',
    'あ',
    'か',
    'さ',
    'た',
    'な',
    'は',
    'ま',
    'や',
    'ら',
    'わ'
];


// =========================
// 現在の表示状態
// =========================

let data = [];
let currentRow = null;
let searchQuery = '';

// 状態変数
let statusFilter = 'all';       // 'all' | 'complete' | 'partial' | 'practice'
let isConfidentFilter = false;  // true / false
let isArtistFilter = false;     // true / false
let favoriteArtistList = [];
let sortOrder = 'artist';       // 'artist' (アーティスト順) | 'title' (曲名順)


// =========================
// 50音用の読みを整理
// =========================

function normalizeForRow(text) {
    if (!text) return '';

    return text
        .normalize('NFC')
        .replace(
            /[\u30A1-\u30F6]/g,
            char =>
                String.fromCharCode(
                    char.charCodeAt(0) - 0x60
                )
        );
}


// =========================
// 何行か判定
// =========================

function getRow(text) {
    if (!text) return '';

    text = normalizeForRow(text);
    const first = text.charAt(0);

    const rowMap = {
        'あ': 'あいうえお',
        'か': 'かきくけこがぎぐげご',
        'さ': 'さしすせそざじずぜぞ',
        'た': 'たちつてとだぢづでど',
        'な': 'なにぬねの',
        'は': 'はひふへほばびぶべぼぱぴぷぺぽ',
        'ま': 'まみむめも',
        'や': 'やゆよ',
        'ら': 'らりるれろ',
        'わ': 'わをん'
    };

    for (const row in rowMap) {
        if (rowMap[row].includes(first)) {
            return row;
        }
    }

    return 'その他';
}


// =========================
// 日本語の並び順
// =========================

const collator = new Intl.Collator('ja', {
    sensitivity: 'base',
    numeric: false
});


// =========================
// 並び替え用の読み
// =========================

function createSortKey(text) {
    if (!text) return '';

    let key = text
        .normalize('NFC')
        .replace(
            /[\u30A1-\u30F6]/g,
            char =>
                String.fromCharCode(
                    char.charCodeAt(0) - 0x60
                )
        );

    const vowelMap = {
        'あ': 'あ', 'か': 'あ', 'が': 'あ', 'さ': 'あ', 'ざ': 'あ', 'た': 'あ', 'だ': 'あ', 'な': 'あ', 'は': 'あ', 'ば': 'あ', 'ぱ': 'あ', 'ま': 'あ', 'や': 'あ', 'ら': 'あ', 'わ': 'あ',
        'い': 'い', 'き': 'い', 'ぎ': 'い', 'し': 'い', 'じ': 'い', 'ち': 'い', 'ぢ': 'い', 'に': 'い', 'ひ': 'い', 'び': 'い', 'ぴ': 'い', 'み': 'い', 'り': 'い',
        'う': 'う', 'く': 'う', 'ぐ': 'う', 'す': 'う', 'ず': 'う', 'つ': 'う', 'づ': 'う', 'ぬ': 'う', 'ふ': 'う', 'ぶ': 'う', 'ぷ': 'う', 'む': 'う', 'ゆ': 'う', 'る': 'う',
        'え': 'え', 'け': 'え', 'げ': 'え', 'せ': 'え', 'ぜ': 'え', 'て': 'え', 'で': 'え', 'ね': 'え', 'へ': 'え', 'べ': 'え', 'ぺ': 'え', 'め': 'え', 'れ': 'え',
        'お': 'お', 'こ': 'お', 'ご': 'お', 'そ': 'お', 'ぞ': 'お', 'と': 'お', 'ど': 'お', 'の': 'お', 'ほ': 'お', 'ぼ': 'お', 'ぽ': 'お', 'も': 'お', 'よ': 'お', 'ろ': 'お', 'を': 'お'
    };

    const smallVowelMap = {
        'ゃ': 'あ',
        'ゅ': 'う',
        'ょ': 'お'
    };

    let result = '';
    let previousMainChar = null;

    for (const char of key) {
        if (char === 'ー') {
            if (result.length > 0 && smallVowelMap[previousMainChar]) {
                result += smallVowelMap[previousMainChar];
            } else if (result.length > 0 && vowelMap[previousMainChar]) {
                result += vowelMap[previousMainChar];
            } else {
                result += 'ー';
            }
            continue;
        }

        result += char;

        if (vowelMap[char] || smallVowelMap[char]) {
            previousMainChar = char;
        } else if (char !== 'っ') {
            previousMainChar = char;
        }
    }

    return result;
}


// =========================
// 読みを比較
// =========================

function compareReading(a, b) {
    return collator.compare(
        createSortKey(a),
        createSortKey(b)
    );
}


// =========================
// 表示する曲を決定（掛け合わせ検索 & ソート）
// =========================

function getVisibleSongs() {
    let songs = [...data];

    // 1. 完成度フィルター
    if (statusFilter === 'complete') {
        songs = songs.filter(song => song.complete === true);
    } else if (statusFilter === 'partial') {
        songs = songs.filter(song => song.complete === null || song.complete === undefined);
    } else if (statusFilter === 'practice') {
        songs = songs.filter(song => song.complete === false);
    }

    // 2. 自信曲フィルター
    if (isConfidentFilter) {
        songs = songs.filter(song => song.confident === true);
    }

    // 3. 好きな歌手フィルター
    if (isArtistFilter) {
        songs = songs.filter(song => favoriteArtistList.includes(song.artist));
    }

    // 4. 50音フィルター
    if (currentRow) {
        songs = songs.filter(song => {
            const targetInitial = sortOrder === 'artist' ? song.artist_initial : song.title_initial;
            return getRow(targetInitial) === currentRow;
        });
    }

    // 5. 検索キーワード
    if (searchQuery) {
        const query = searchQuery.toLowerCase();
        songs = songs.filter(song => {
            const artist = (song.artist || '').toLowerCase();
            const title = (song.title || '').toLowerCase();
            const artistInitial = (song.artist_initial || '').toLowerCase();
            const titleInitial = (song.title_initial || '').toLowerCase();

            return (
                artist.includes(query) ||
                title.includes(query) ||
                artistInitial.includes(query) ||
                titleInitial.includes(query)
            );
        });
    }

    // 6. ソート実行
    songs.sort((a, b) => {
        if (sortOrder === 'artist') {
            const artistResult = compareReading(a.artist_initial, b.artist_initial);
            if (artistResult !== 0) return artistResult;

            const titleResult = compareReading(a.title_initial, b.title_initial);
            if (titleResult !== 0) return titleResult;

            return collator.compare(a.title, b.title);
        } else {
            // 曲名順
            const titleResult = compareReading(a.title_initial, b.title_initial);
            if (titleResult !== 0) return titleResult;

            const artistResult = compareReading(a.artist_initial, b.artist_initial);
            if (artistResult !== 0) return artistResult;

            return collator.compare(a.artist, b.artist);
        }
    });

    return songs;
}


// =========================
// 曲一覧を表示
// =========================

function displaySongs(songs) {
    list.innerHTML = '';

    if (songs.length === 0) {
        list.textContent = '該当する曲がありません';
        return;
    }

    let currentGroup = '';
    let groupSongsContainer = null;

    // 曲名順（sortOrder === 'title'）の場合もアコーディオンを全開にする判定を追加
    const shouldOpen = sortOrder === 'title' || isConfidentFilter || (
        !searchQuery &&
        currentRow === null &&
        !isArtistFilter &&
        statusFilter === 'all'
    );

    const groupCounts = {};
    songs.forEach(song => {
        const key = sortOrder === 'artist'
            ? song.artist
            : (getRow(song.title_initial) ? getRow(song.title_initial) + '行' : 'その他');
        groupCounts[key] = (groupCounts[key] || 0) + 1;
    });

    songs.forEach(song => {
        const groupKey = sortOrder === 'artist' 
            ? song.artist 
            : (getRow(song.title_initial) ? getRow(song.title_initial) + '行' : 'その他');

        if (groupKey !== currentGroup) {
            currentGroup = groupKey;

            const groupHeaderDiv = document.createElement('div');
            groupHeaderDiv.className = 'artist';

            const nameSpan = document.createElement('span');
            nameSpan.textContent = groupKey;
            groupHeaderDiv.appendChild(nameSpan);

            const countSpan = document.createElement('span');
            countSpan.className = 'artist-count';
            countSpan.textContent = `（${groupCounts[groupKey]}）`;
            groupHeaderDiv.appendChild(countSpan);

            const newGroupSongs = document.createElement('div');
            newGroupSongs.className = 'artist-songs';

            const innerSongs = document.createElement('div');
            innerSongs.className = 'artist-songs-inner';
            newGroupSongs.appendChild(innerSongs);

            if (shouldOpen) {
                newGroupSongs.classList.remove('collapsed');
                groupHeaderDiv.classList.remove('collapsed');
            } else {
                newGroupSongs.classList.add('collapsed');
                groupHeaderDiv.classList.add('collapsed');
            }

            groupHeaderDiv.addEventListener('click', () => {
                groupHeaderDiv.classList.toggle('collapsed');
                newGroupSongs.classList.toggle('collapsed');
                updateSongCount();
            });

            const groupDiv = document.createElement('div');
            groupDiv.className = 'artist-group';
            groupDiv.appendChild(groupHeaderDiv);
            groupDiv.appendChild(newGroupSongs);
            list.appendChild(groupDiv);

            groupSongsContainer = innerSongs;
        }

        const songDiv = document.createElement('div');
        songDiv.className = 'song';
        songDiv.title = 'タップで曲名をコピー';
        songDiv._song = song;
        songDiv.addEventListener('click', () => {
            copyRequestText(song);
        });

        const titleDiv = document.createElement('div');
        titleDiv.textContent = sortOrder === 'title'
            ? `${song.title} (${song.artist})`
            : song.title;
        if (newSongIds.has(song.id)) {
            titleDiv.appendChild(makeTag('NEW', 'song-tag tag-new'));
        }
        if (song.complete) {
            titleDiv.appendChild(makeTag('機材曲', 'song-tag tag-full'));
        } else if (song.complete === null || song.complete === undefined) {
            titleDiv.appendChild(makeTag('両方', 'song-tag tag-both'));
        }
        if (song.confident) {
            titleDiv.appendChild(makeTag('自信曲', 'song-tag tag-confident'));
        }
        if (song.complete === false) {
            titleDiv.appendChild(makeTag('弾き語り', 'song-tag tag-practice'));
        }

        songDiv.appendChild(titleDiv);
        groupSongsContainer.appendChild(songDiv);
    });
}


// =========================
// 曲数表示
// =========================

function updateSongCount() {
    updateToggleAllLabel();
    const total = data.length;

    const visible = document.querySelectorAll(
        '.artist-songs:not(.collapsed) .song'
    ).length;

    if (searchQuery) {
        const filtered = getVisibleSongs(data).length;
        songCount.textContent = `「${searchQuery}」を含む ${visible}曲 / ${filtered}曲`;
    } else if (
        currentRow !== null ||
        isConfidentFilter ||
        isArtistFilter ||
        statusFilter !== 'all'
    ) {
        const filtered = getVisibleSongs(data).length;
        songCount.textContent = `${visible}曲 / ${filtered}曲`;
    } else if (visible === total) {
        songCount.textContent = `曲数：${total}曲`;
    } else {
        songCount.textContent = `全${total}曲（表示中${visible}曲）`;
    }
}


// =========================
// 完成度フィルターイベント
// =========================

function setStatusFilter(type, activeTab) {
    statusFilter = type;
    
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    activeTab.classList.add('active');
    
    render();
}

if (filterAll) filterAll.addEventListener('click', () => setStatusFilter('all', filterAll));
if (filterComplete) filterComplete.addEventListener('click', () => setStatusFilter('complete', filterComplete));
if (filterPartial) filterPartial.addEventListener('click', () => setStatusFilter('partial', filterPartial));
if (filterPractice) filterPractice.addEventListener('click', () => setStatusFilter('practice', filterPractice));


// =========================
// お気に入り・クイックフィルター表示
// =========================

function displayFavoriteArtists(favoriteList) {
    favoriteArtistList = favoriteList || [];
    favoriteArtistsContainer.innerHTML = '';

    // 好きな歌手ボタン
    if (favoriteArtistList.length > 0) {
        const artistButton = document.createElement('button');
        artistButton.textContent = '好きな歌手';
        artistButton.className = 'chip-btn';
        artistButton.addEventListener('click', () => {
            isArtistFilter = !isArtistFilter;
            artistButton.classList.toggle('active', isArtistFilter);
            render();
        });
        favoriteArtistsContainer.appendChild(artistButton);
    }

    // 自信曲ボタン
    const confidentButton = document.createElement('button');
    confidentButton.textContent = '自信曲';
    confidentButton.className = 'chip-btn';
    confidentButton.addEventListener('click', () => {
        isConfidentFilter = !isConfidentFilter;
        confidentButton.classList.toggle('active', isConfidentFilter);
        render();
    });
    favoriteArtistsContainer.appendChild(confidentButton);
}


// =========================
// 下部の現在モード表示更新
// =========================

function updateCurrentMode() {
    let labels = [];

    // 完成度
    if (statusFilter === 'complete') labels.push('機材曲');
    else if (statusFilter === 'partial') labels.push('両方');
    else if (statusFilter === 'practice') labels.push('弾き語り');

    // クイックフィルター
    if (isConfidentFilter) labels.push('自信曲');
    if (isArtistFilter) labels.push('好きな歌手');

    if (labels.length > 0) {
        currentMode.textContent = labels.join(' + ') + ' ▾';
        currentMode.classList.add('filtering');
    } else {
        currentMode.textContent = 'フィルター ▾';
        currentMode.classList.remove('filtering');
    }
}


// =========================
// メニュー開閉制御（修正一本化版）
// =========================

function closeAllMenus() {
    if (artistNav) artistNav.classList.remove('open');
    if (modeMenu) modeMenu.classList.remove('open');
    if (menuButton) {
        menuButton.classList.remove('open'); // ★ textContent の指定を削除
    }
    if (currentMode) currentMode.classList.remove('open');
}

// 50音メニューボタン
if (menuButton) {
    menuButton.addEventListener('click', (e) => {
        e.stopPropagation();
        const isCurrentlyOpen = artistNav.classList.contains('open');
        closeAllMenus();

        if (!isCurrentlyOpen) {
            artistNav.classList.add('open');
            menuButton.classList.add('open'); // ★ textContent の指定を削除し、.open クラスの付与のみでアニメーションさせる
        }
    });
}

// フィルターメニューボタン
if (currentMode) {
    currentMode.addEventListener('click', (e) => {
        e.stopPropagation();
        const isCurrentlyOpen = modeMenu.classList.contains('open');
        closeAllMenus();

        if (!isCurrentlyOpen) {
            modeMenu.classList.add('open');
            currentMode.classList.add('open');
        }
    });
}

// メニュー枠外（背景等）をクリックした時のみメニューを閉じる
document.addEventListener('click', (e) => {
    const isClickInsideMenu = e.target.closest('#mode-menu') || 
                              e.target.closest('#artist-nav') || 
                              e.target.closest('#control-area');

    if (!isClickInsideMenu) {
        closeAllMenus();
    }
});

// ESCキー対応
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        closeAllMenus();
    }
});


// =========================
// 現在の条件で再表示
// =========================

function render() {
    const visibleSongs = getVisibleSongs();
    displaySongs(visibleSongs);
    updateCurrentMode();
    updateSongCount();
}


// =========================
// ナビゲーションメニュー（50音＋ソート切替）生成
// =========================

function buildNavMenu() {
    nav.innerHTML = '';

    // 1. ソート切替ボタンエリア
    const sortContainer = document.createElement('div');
    sortContainer.className = 'sort-container';
    sortContainer.style.cssText = `
        display: flex;
        gap: 8px;
        padding: 4px;
        margin-bottom: 8px;
        width: 100%;
        box-sizing: border-box;
    `;

    const artistSortBtn = document.createElement('button');
    artistSortBtn.textContent = '歌手順';
    artistSortBtn.className = sortOrder === 'artist' ? 'active' : '';
    artistSortBtn.style.flex = '1';

    const titleSortBtn = document.createElement('button');
    titleSortBtn.textContent = '曲名順';
    titleSortBtn.className = sortOrder === 'title' ? 'active' : '';
    titleSortBtn.style.flex = '1';

    artistSortBtn.addEventListener('click', () => {
        sortOrder = 'artist';
        artistSortBtn.classList.add('active');
        titleSortBtn.classList.remove('active');
        render(); // 再描画のみ行い、メニューは閉じない
    });

    titleSortBtn.addEventListener('click', () => {
        sortOrder = 'title';
        titleSortBtn.classList.add('active');
        artistSortBtn.classList.remove('active');
        render(); // 再描画のみ行い、メニューは閉じない
    });

    sortContainer.appendChild(artistSortBtn);
    sortContainer.appendChild(titleSortBtn);
    nav.appendChild(sortContainer);

    // 2. 50音ボタンエリア
    const initialsContainer = document.createElement('div');
    initialsContainer.className = 'initials-container';
    initialsContainer.style.cssText = `
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
        justify-content: center;
        width: 100%;
    `;

    initials.forEach(initial => {
        const button = document.createElement('button');
        button.textContent = initial;
        if ((initial === '一覧' && currentRow === null) || initial === currentRow) {
            button.classList.add('active');
        }

        button.addEventListener('click', () => {
            if (initial === '一覧') {
                currentRow = null;
            } else {
                currentRow = initial;
            }

            document.querySelectorAll('.initials-container button').forEach(navButton => {
                navButton.classList.remove('active');
            });

            button.classList.add('active');
            render();
        });

        initialsContainer.appendChild(button);
    });

    nav.appendChild(initialsContainer);
}


// =========================
// 曲を読み込む
// =========================

// 読み込み失敗時の表示（再読み込みボタン付き）
// 通信エラーと「存在しない」を区別するために使う
function showLoadError(message) {
    list.textContent = '';
    const text = document.createElement('p');
    text.textContent = message;
    const retryButton = document.createElement('button');
    retryButton.textContent = '再読み込み';
    retryButton.addEventListener('click', () => {
        list.textContent = '読み込み中...';
        loadSongs();
    });
    list.appendChild(text);
    list.appendChild(retryButton);
}

// Supabaseへの問い合わせを、通信エラー時に最大3回まで再試行する
async function queryWithRetry(buildQuery) {
    let data = null;
    let error = null;
    for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt > 0) {
            await new Promise(resolve => setTimeout(resolve, 1500));
        }
        const result = await buildQuery();
        data = result.data;
        error = result.error;
        if (!error) break;
        console.error(`Fetch error (attempt ${attempt + 1}):`, error);
    }
    return { data, error };
}

// =========================
// 前回データのコピー（端末内への保存）
// =========================

const CACHE_PREFIX = 'songlist-cache-aa-v1:';

function readCache(urlId) {
    try {
        const raw = localStorage.getItem(CACHE_PREFIX + urlId);
        return raw ? JSON.parse(raw) : null;
    } catch (e) {
        return null;
    }
}

function writeCache(urlId, streamer, songs) {
    try {
        localStorage.setItem(
            CACHE_PREFIX + urlId,
            JSON.stringify({ streamer: streamer, songs: songs })
        );
    } catch (e) {
        // 保存できなくても表示には影響させない
    }
}

function clearCache(urlId) {
    try {
        localStorage.removeItem(CACHE_PREFIX + urlId);
    } catch (e) {
        // 何もしない
    }
}

async function loadSongs() {
    const params = new URLSearchParams(window.location.search);
    let urlId = params.get('streamer');

    if (urlId) {
        try {
            // URLデコードし、末尾のスラッシュや余計な空白・制御文字を完全に除去
            urlId = decodeURIComponent(urlId)
                .trim()
                .replace(/\/+$/, '') // 末尾の / を削除
                .toLowerCase();      // 小文字に統一
        } catch (e) {
            console.error('URL decode error:', e);
        }
    }

    if (!urlId) {
        list.textContent = 'ストリーマーが指定されていません';
        return;
    }

    // 前回のコピーがあれば、先にそれを表示する（裏で最新データを取り直す）
    const cached = readCache(urlId);
    if (cached) {
        applyData(cached.streamer, cached.songs);
    }

    // 配信者と曲一覧を1回の問い合わせでまとめて取得する
    const query = 'streamers?select=*,' +
        'streamer_songs(id,complete,confident,song:songs(id,title,title_initial,artist:artists(id,name,artist_initial)))' +
        '&url_id=ilike.' + encodeURIComponent(urlId);
    const { data: streamerData, error: streamerError } = await queryWithRetry(() => supabaseFetch(query));

    // 通信エラーの場合：コピーを表示できていればそのまま使い続ける
    if (streamerError) {
        if (!cached) {
            showLoadError('読み込みに失敗しました。通信環境の良いところで、もう一度お試しください。');
        }
        return;
    }

    const streamer = streamerData && streamerData.length > 0 ? streamerData[0] : null;

    if (!streamer) {
        clearCache(urlId);
        list.textContent = 'ストリーマーが見つかりません';
        return;
    }

    const songs = (streamer.streamer_songs || [])
        .filter(row => row.song && row.song.artist)
        .map(row => {
            return {
                id: row.song.id,
                title: row.song.title,
                title_initial: row.song.title_initial,
                artist: row.song.artist.name,
                artist_initial: row.song.artist.artist_initial,
                complete: row.complete,
                confident: row.confident
            };
        });

    // コピー保存用に、埋め込み済みの曲データを除いた配信者情報だけを残す
    const streamerOnly = { ...streamer };
    delete streamerOnly.streamer_songs;

    applyData(streamerOnly, songs);
    writeCache(urlId, streamerOnly, songs);
}


// 配信者のデザイン（名前・背景・フォント・色・お気に入り）を画面へ反映する
function applyStreamerDesign(streamer) {
    streamerName.textContent = streamer.name;

    if (streamer.background_image) {
        document.documentElement.style.setProperty(
            '--background-image',
            `url('${streamer.background_image}')`
        );
    }

    if (streamer.font_family) {
        const rawFontFamily = streamer.font_family.trim();
        const dynamicStyles = document.getElementById('dynamic-styles');

        if (dynamicStyles) {
            const primaryFont = rawFontFamily.split(',')[0].replace(/['"]/g, '').trim();

            const googleFontMap = {
                'M PLUS Rounded 1c': 'family=M+PLUS+Rounded+1c:wght@400;700',
                'Zen Maru Gothic': 'family=Zen+Maru+Gothic:wght@400;500;700',
                'Shippori Mincho': 'family=ShipporiMincho:wght@400;700',
            };

            let importCss = '';

            if (googleFontMap[primaryFont]) {
                const fontParam = googleFontMap[primaryFont];
                const fontImportUrl = `https://fonts.googleapis.com/css2?${fontParam}&display=swap`;
                importCss = `@import url('${fontImportUrl}');\n`;
            }

            dynamicStyles.textContent = `
                ${importCss}
                body, body *, button, input {
                    font-family: ${rawFontFamily} !important;
                }
            `;
        }
    }

    if (streamer.title_color) {
        document.documentElement.style.setProperty(
            '--text-color',
            streamer.title_color
        );
    }

    if (streamer.artist_color) {
        document.documentElement.style.setProperty(
            '--artist-color',
            streamer.artist_color
        );
    }


    if (streamer.theme_color) {
        document.documentElement.style.setProperty(
            '--theme-color',
            streamer.theme_color
        );
    }

    displayFavoriteArtists(streamer.favorite_artists || []);

    // 白文字など明るい文字色のページでは、背景側を暗くして文字が見えるようにする
    document.body.classList.toggle(
        'light-text',
        isLightColor(streamer.artist_color || streamer.title_color)
    );
    document.body.classList.toggle(
        'light-theme',
        isLightColor(streamer.theme_color)
    );
}

// 色の明るさ（相対輝度）を判定する
function isLightColor(color) {
    if (!color) return false;
    const hex = color.trim().replace('#', '');
    const full = hex.length === 3
        ? hex.split('').map(ch => ch + ch).join('')
        : hex;
    if (!/^[0-9a-fA-F]{6}$/.test(full)) return false;
    const r = parseInt(full.slice(0, 2), 16) / 255;
    const g = parseInt(full.slice(2, 4), 16) / 255;
    const b = parseInt(full.slice(4, 6), 16) / 255;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6;
}


// 配信者情報と曲一覧をまとめて画面へ反映する
function applyData(streamer, songs) {
    applyStreamerDesign(streamer);

    // ページ最下部の管理リンク（配信者IDを引き継ぐ）
    const adminLink = document.getElementById('admin-link');
    if (adminLink && streamer.id) adminLink.href = `shinki/addddadddeletelete.html?id=${streamer.id}`;
    const designLink = document.getElementById('design-link');
    if (designLink && streamer.id) designLink.href = `shinki/custom/setting.html?id=${streamer.id}`;

    // 管理リンクは、この端末に管理キーの記憶がある配信者本人にだけ表示する
    try {
        const storedCredentials = JSON.parse(localStorage.getItem('songlist.management.credentials') || 'null');
        const footer = document.getElementById('site-footer');
        if (footer && storedCredentials && String(storedCredentials.streamerId) === String(streamer.id)) {
            footer.hidden = false;
        }
    } catch (e) {
        // 記憶が無い・読めない場合はリンクを出さない
    }

    // ブラウザのタブや履歴で誰のページか分かるよう、タイトルへ名前と曲数を入れる
    document.title = `${streamer.name}の歌リスト（${songs.length}曲）`;
    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) ogTitle.setAttribute('content', document.title);
    const ogDescription = document.querySelector('meta[property="og:description"]');
    if (ogDescription) ogDescription.setAttribute('content', `${streamer.name}さんが歌える曲の一覧です（全${songs.length}曲）。`);

    // 最近追加された曲（登録IDの大きい順に最大3曲）をNEW表示にする
    newSongIds = new Set(
        songs.length >= 8
            ? [...songs].sort((a, b) => b.id - a.id).slice(0, 3).map(song => song.id)
            : []
    );

    data = songs;

    buildNavMenu();
    render();
}



// =========================
// リクエスト文コピー・おまかせ
// =========================

const omakaseButton = document.getElementById('omakase-button');

let newSongIds = new Set();

const shareButton = document.getElementById('share-button');

let qrLibPromise = null;

function loadQrLib() {
    if (window.qrcode) return Promise.resolve();
    if (!qrLibPromise) {
        qrLibPromise = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'qrcode.min.js';
            script.onload = resolve;
            script.onerror = reject;
            document.head.appendChild(script);
        });
    }
    return qrLibPromise;
}

// QRの中央に重ねるブランドロゴ（先読みしておく）
const qrLogoImg = new Image();
qrLogoImg.src = 'apple-touch-icon.png';

function openShareCard() {
    let overlay = document.getElementById('share-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'share-overlay';
        overlay.innerHTML = `
            <div class="share-card">
                <div class="share-brand"><img class="share-brand-icon" src="favicon.svg" alt=""><img class="share-brand-word" src="wordmark-dark.svg" alt="ふわりすと"></div>
                <div class="share-title"></div>
                <div class="share-qr"></div>
                <div class="share-url"></div>
                <div class="share-actions">
                    <button type="button" class="share-do primary">共有する</button>
                    <button type="button" class="share-save">画像で保存</button>
                    <button type="button" class="share-copy">URLをコピー</button>
                    <button type="button" class="share-close">閉じる</button>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) overlay.classList.remove('visible');
        });
        overlay.querySelector('.share-close').addEventListener('click', () => {
            overlay.classList.remove('visible');
        });
        overlay.querySelector('.share-save').addEventListener('click', async () => {
            try {
                await loadQrLib();
                const url = location.href;
                const qr = qrcode(0, 'H');
                qr.addData(url);
                qr.make();
                const count = qr.getModuleCount();
                const cell = 14;
                const quiet = 4;
                const qrSize = (count + quiet * 2) * cell;
                const W = Math.max(qrSize + 80, 560);
                const H = qrSize + 192;
                const canvas = document.createElement('canvas');
                canvas.width = W;
                canvas.height = H;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, W, H);
                ctx.textAlign = 'center';
                ctx.fillStyle = '#222222';
                ctx.font = '700 30px sans-serif';
                ctx.fillText(document.title, W / 2, 54);
                const ox = (W - qrSize) / 2;
                const oy = 78;
                ctx.fillStyle = '#000000';
                for (let r = 0; r < count; r++) {
                    for (let c = 0; c < count; c++) {
                        if (qr.isDark(r, c)) {
                            ctx.fillRect(ox + (c + quiet) * cell, oy + (r + quiet) * cell, cell, cell);
                        }
                    }
                }
                if (qrLogoImg.complete && qrLogoImg.naturalWidth) {
                    const ls = Math.round(qrSize * 0.20);
                    const lx = ox + (qrSize - ls) / 2;
                    const ly = oy + (qrSize - ls) / 2;
                    const pad = Math.round(ls * 0.07);
                    const frameSize = ls + pad * 2;
                    const frameRadius = Math.round(frameSize * 0.16);
                    ctx.fillStyle = '#ffffff';
                    if (ctx.roundRect) {
                        ctx.beginPath();
                        ctx.roundRect(lx - pad, ly - pad, frameSize, frameSize, frameRadius);
                        ctx.fill();
                    } else {
                        ctx.fillRect(lx - pad, ly - pad, frameSize, frameSize);
                    }
                    ctx.drawImage(qrLogoImg, lx, ly, ls, ls);
                }
                ctx.fillStyle = '#666666';
                ctx.font = '20px sans-serif';
                ctx.fillText(url, W / 2, oy + qrSize + 46);
                ctx.fillStyle = '#e02881';
                ctx.font = '600 20px sans-serif';
                ctx.fillText('ふわりすと', W / 2, oy + qrSize + 82);
                canvas.toBlob((blob) => {
                    if (!blob) {
                        showToast('保存できませんでした');
                        return;
                    }
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(blob);
                    a.download = 'fuwarist-qr.png';
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
                    showToast('QRコードの画像を保存しました');
                }, 'image/png');
            } catch (e) {
                showToast('保存できませんでした');
            }
        });
        overlay.querySelector('.share-copy').addEventListener('click', async () => {
            const ok = await copyText(location.href);
            showToast(ok ? 'リンクをコピーしました' : 'コピーできませんでした');
        });
        const doButton = overlay.querySelector('.share-do');
        if (navigator.share) {
            doButton.addEventListener('click', async () => {
                try {
                    await navigator.share({ title: document.title, url: location.href });
                } catch (e) {
                    // 共有をキャンセルした場合は何もしない
                }
            });
        } else {
            doButton.style.display = 'none';
        }
    }

    overlay.querySelector('.share-title').textContent = document.title;
    overlay.querySelector('.share-url').textContent = location.href;
    const qrBox = overlay.querySelector('.share-qr');
    qrBox.innerHTML = '';
    loadQrLib().then(() => {
        try {
            const qr = qrcode(0, 'H');
            qr.addData(location.href);
            qr.make();
            qrBox.innerHTML = qr.createSvgTag(4, 4);
            const logoImg = document.createElement('img');
            logoImg.src = 'apple-touch-icon.png';
            logoImg.className = 'share-qr-logo';
            logoImg.alt = '';
            qrBox.appendChild(logoImg);
        } catch (e) {
            qrBox.innerHTML = '';
        }
    }).catch(() => {
        qrBox.innerHTML = '';
    });
    overlay.classList.add('visible');
}

if (shareButton) {
    shareButton.addEventListener('click', openShareCard);
}

function makeTag(text, className) {
    const tag = document.createElement('span');
    tag.className = className;
    tag.textContent = text;
    return tag;
}

function requestText(song) {
    return `「${song.title}」（${song.artist}）`;
}

async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch (e) {
        // クリップボードAPIが使えない環境向けの代替手段
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        let ok = false;
        try {
            ok = document.execCommand('copy');
        } catch (err) {
            ok = false;
        }
        document.body.removeChild(textarea);
        return ok;
    }
}

function copyRequestText(song) {
    copyText(requestText(song)).then(ok => {
        showToast(ok ? '曲名をコピーしました' : 'コピーできませんでした');
    });
}

let toastTimer = null;

function showToast(message) {
    let toast = document.getElementById('toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'toast';
        document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        toast.classList.remove('visible');
    }, 2000);
}

// 選ばれた曲までスクロールして、少し光らせて場所を示す
function revealOmakaseSong() {
    if (!omakaseSong) return;
    document.querySelectorAll('.song.omakase-highlight').forEach(div => {
        div.classList.remove('omakase-highlight');
    });
    const divs = document.querySelectorAll('.artist-songs:not(.collapsed) .song');
    for (const div of divs) {
        if (div._song === omakaseSong) {
            div.scrollIntoView({ block: 'center', behavior: 'smooth' });
            div.classList.add('omakase-highlight');
            setTimeout(() => div.classList.remove('omakase-highlight'), 3000);
            break;
        }
    }
}

let omakaseSong = null;

function pickOmakase() {
    if (!data || data.length === 0) return;

    // 今開いているアコーディオンの中から選ぶ。
    // 全部閉じていたら、今画面に表示されている（検索・絞り込み・並び替え適用後の）曲から選ぶ
    let pool = [];
    document.querySelectorAll('.artist-songs:not(.collapsed) .song').forEach(div => {
        if (div._song) pool.push(div._song);
    });
    if (pool.length === 0) {
        document.querySelectorAll('#song-list .song').forEach(div => {
            if (div._song) pool.push(div._song);
        });
    }
    if (pool.length === 0) {
        showToast('表示中の曲がありません');
        return;
    }
    omakaseSong = pool[Math.floor(Math.random() * pool.length)];

    let overlay = document.getElementById('omakase-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'omakase-overlay';
        overlay.innerHTML = `
            <div class="omakase-card">
                <div class="omakase-label">おまかせの1曲</div>
                <div class="omakase-title"></div>
                <div class="omakase-artist"></div>
                <div class="omakase-actions">
                    <button type="button" class="primary" id="omakase-copy">曲名をコピー</button>
                    <button type="button" id="omakase-again">もう一度</button>
                    <button type="button" id="omakase-close">閉じる</button>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);
        const closeOmakase = () => {
            overlay.classList.remove('visible');
            revealOmakaseSong();
        };
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) closeOmakase();
        });
        overlay.querySelector('#omakase-close').addEventListener('click', closeOmakase);
        overlay.querySelector('#omakase-again').addEventListener('click', pickOmakase);
        overlay.querySelector('#omakase-copy').addEventListener('click', () => {
            if (omakaseSong) copyRequestText(omakaseSong);
        });
    }

    overlay.querySelector('.omakase-title').textContent = omakaseSong.title;
    overlay.querySelector('.omakase-artist').textContent = omakaseSong.artist;
    overlay.classList.add('visible');
}


if (omakaseButton) {
    omakaseButton.addEventListener('click', pickOmakase);
}


// =========================
// アコーディオン一括開閉
// =========================

const toggleAllButton = document.getElementById('toggle-all-button');

function updateToggleAllLabel() {
    if (!toggleAllButton) return;
    const anyClosed = document.querySelector('.artist-songs.collapsed') !== null;
    toggleAllButton.textContent = anyClosed ? '全て開く' : '全て閉じる';
}

function toggleAllGroups() {
    const containers = document.querySelectorAll('.artist-songs');
    if (containers.length === 0) return;
    const anyClosed = document.querySelector('.artist-songs.collapsed') !== null;
    containers.forEach(container => {
        container.classList.toggle('collapsed', !anyClosed);
    });
    document.querySelectorAll('.artist').forEach(header => {
        header.classList.toggle('collapsed', !anyClosed);
    });
    updateToggleAllLabel();
    updateSongCount();
}

if (toggleAllButton) {
    toggleAllButton.addEventListener('click', toggleAllGroups);
}


// =========================
// 検索メニュー
// =========================

songSearch.addEventListener('input', () => {
    searchQuery = songSearch.value.trim();
    searchClear.classList.toggle('visible', searchQuery.length > 0);

    if (searchQuery) {
        currentRow = null;
        document.querySelectorAll('#artist-nav button').forEach(button => {
            button.classList.remove('active');
        });
    }

    render();
});

searchClear.addEventListener('click', () => {
    songSearch.value = '';
    searchQuery = '';
    searchClear.classList.remove('visible');
    render();
    songSearch.focus();
});


// =========================
// 実行
// =========================

document.addEventListener('DOMContentLoaded', () => {
    loadSongs();
});