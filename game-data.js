/**
 * リバーシ（2回タップ確定オセロ） - 可変データ一括定義モジュール
 *
 * 設計方針（拡張性ハーネス）:
 * - アプリ内のすべての可変データ（文言、ルール、盤面テーマ、CPU難易度、
 *   評価重み、初期配置、効果音プリセット、保存キー等）はこのファイルで一元管理します。
 * - このファイルの内容を編集するだけで、別テーマのボードゲームや別言語版へ容易に差し替えられます。
 */

export const GAME_DATA = {
  app: {
    id: 'reversi-2tap',
    title: '実況リバーシー',
    subtitle: '2回タップ確定',
    storageKey: 'reversi_2tap_state_v1',
    statsKey: 'reversi_2tap_stats_v1',
    settingsKey: 'reversi_2tap_settings_v2',
    boardSize: 8,
    colLabels: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'],
    rowLabels: ['1', '2', '3', '4', '5', '6', '7', '8'],
    confirmDebounceMs: 90,
    passDelayMs: 1200,
    /* TODO: 画像差し替え用パス (例: './assets/logo.png') */
    logoImagePath: null,
  },

  players: {
    black: {
      id: 1,
      key: 'black',
      name: '黒',
      shortName: '黒',
      turnLabel: '黒の番',
      symbol: '●',
      /* TODO: 画像差し替え用パス (例: './assets/disc-black.png') */
      discImagePath: null,
    },
    white: {
      id: 2,
      key: 'white',
      name: '白',
      shortName: '白',
      turnLabel: '白の番',
      symbol: '○',
      /* TODO: 画像差し替え用パス (例: './assets/disc-white.png') */
      discImagePath: null,
    },
  },

  // 初期盤面配置（row, col, player）
  initialPieces: [
    { row: 3, col: 3, player: 2 },
    { row: 3, col: 4, player: 1 },
    { row: 4, col: 3, player: 1 },
    { row: 4, col: 4, player: 2 },
  ],

  // 盤面上の星（目印ドット）座標
  starPoints: [
    { row: 2, col: 2 },
    { row: 2, col: 6 },
    { row: 6, col: 2 },
    { row: 6, col: 6 },
  ],

  // 8方向探索ベクトル
  directions: [
    [-1, -1], [-1, 0], [-1, 1],
    [0, -1],           [0, 1],
    [1, -1],  [1, 0],  [1, 1],
  ],

  // 対戦モード定義
  modes: [
    {
      id: 'cpu',
      label: 'CPU対戦',
      description: 'コンピュータと1対1で対戦',
    },
    {
      id: 'pvp',
      label: '2人対戦',
      description: '1台の端末で交互に打つ',
    },
  ],

  // CPU難易度定義（思考ロジックのパラメータをデータ化）
  cpuLevels: [
    {
      id: 'easy',
      label: 'かんたん',
      description: '初心者向け。ミスも含めてゆったり対戦',
      strategy: 'easy',
      depth: 1,
      randomness: 0.45,
      thinkDelayMs: 500,
      endgameSolveEmpty: 0,
    },
    {
      id: 'normal',
      label: 'ふつう',
      description: '角や辺を意識してバランスよく打つ',
      strategy: 'weighted',
      depth: 2,
      randomness: 0.14,
      thinkDelayMs: 600,
      endgameSolveEmpty: 4,
    },
    {
      id: 'hard',
      label: 'つよい',
      description: '先読み＋終盤完全読みで手強く対戦',
      strategy: 'minimax',
      depth: 4,
      randomness: 0.02,
      thinkDelayMs: 700,
      endgameSolveEmpty: 8,
    },
  ],

  // 盤面の評価重みテーブル（CPU思考用）
  positionWeights: [
    [120, -25,  20,   5,   5,  20, -25, 120],
    [-25, -45,  -5,  -5,  -5,  -5, -45, -25],
    [ 20,  -5,  15,   3,   3,  15,  -5,  20],
    [  5,  -5,   3,   3,   3,   3,  -5,   5],
    [  5,  -5,   3,   3,   3,   3,  -5,   5],
    [ 20,  -5,  15,   3,   3,  15,  -5,  20],
    [-25, -45,  -5,  -5,  -5,  -5, -45, -25],
    [120, -25,  20,   5,   5,  20, -25, 120],
  ],

  // 盤面テーマ定義（画像を使わずCSSグラデーションのみで表現）
  themes: [
    {
      id: 'classic',
      name: 'クラシック緑',
      /* TODO: 画像差し替え用パス (例: './assets/board-classic.jpg') */
      boardTexturePath: null,
      swatch: 'linear-gradient(135deg, #1b6b47 0%, #0f472d 100%)',
      frameBg: 'linear-gradient(145deg, #7c512b 0%, #5a381b 52%, #432711 100%)',
      frameBorder: '#351f0d',
      feltBg: 'radial-gradient(circle at 32% 24%, #1e744e 0%, #14583a 58%, #0d4029 100%)',
      cellBg: 'rgba(18, 92, 58, 0.25)',
      cellHoverBg: 'rgba(255, 255, 255, 0.08)',
      lineColor: 'rgba(7, 33, 21, 0.58)',
      coordColor: 'rgba(243, 232, 210, 0.85)',
      dotColor: 'rgba(255, 255, 255, 0.32)',
      starColor: 'rgba(7, 33, 21, 0.65)',
      themeColorMeta: '#145338',
    },
    {
      id: 'indigo',
      name: '藍インディゴ',
      /* TODO: 画像差し替え用パス (例: './assets/board-indigo.jpg') */
      boardTexturePath: null,
      swatch: 'linear-gradient(135deg, #2b4c73 0%, #1a314d 100%)',
      frameBg: 'linear-gradient(145deg, #646a73 0%, #444952 52%, #2f333a 100%)',
      frameBorder: '#21242a',
      feltBg: 'radial-gradient(circle at 32% 24%, #315985 0%, #234266 58%, #182f4a 100%)',
      cellBg: 'rgba(28, 56, 88, 0.25)',
      cellHoverBg: 'rgba(255, 255, 255, 0.09)',
      lineColor: 'rgba(10, 22, 38, 0.55)',
      coordColor: 'rgba(226, 234, 245, 0.85)',
      dotColor: 'rgba(255, 255, 255, 0.34)',
      starColor: 'rgba(10, 22, 38, 0.65)',
      themeColorMeta: '#234266',
    },
    {
      id: 'walnut',
      name: '胡桃ダーク',
      /* TODO: 画像差し替え用パス (例: './assets/board-walnut.jpg') */
      boardTexturePath: null,
      swatch: 'linear-gradient(135deg, #5e4738 0%, #3d2d23 100%)',
      frameBg: 'linear-gradient(145deg, #8a735f 0%, #635142 52%, #47392d 100%)',
      frameBorder: '#30251d',
      feltBg: 'radial-gradient(circle at 32% 24%, #695141 0%, #4e3b2e 58%, #382a20 100%)',
      cellBg: 'rgba(62, 46, 36, 0.28)',
      cellHoverBg: 'rgba(255, 255, 255, 0.08)',
      lineColor: 'rgba(24, 15, 10, 0.6)',
      coordColor: 'rgba(240, 230, 216, 0.85)',
      dotColor: 'rgba(255, 255, 255, 0.32)',
      starColor: 'rgba(24, 15, 10, 0.65)',
      themeColorMeta: '#4e3b2e',
    },
  ],

  // 初期設定値
  defaultSettings: {
    mode: 'cpu',
    cpuLevel: 'normal',
    humanColor: 1, // 1: 黒（先手）, 2: 白（後手）
    themeId: 'classic',
    showHints: false,
    showFlipCount: true,
    soundEnabled: true,
    voiceEnabled: true,
    crowdEnabled: false,
    animationsEnabled: false, // デフォルトオフ（設定画面からオン可能）
  },

  // 初期戦績レコード（CPU対戦時のみ記録）
  defaultStats: {
    cpu: {
      easy:   { wins: 0, losses: 0, draws: 0 },
      normal: { wins: 0, losses: 0, draws: 0 },
      hard:   { wins: 0, losses: 0, draws: 0 },
    },
    bestDiff: 0,
    currentStreak: 0,
    bestStreak: 0,
  },

  // UIメッセージ辞書
  messages: {
    idlePrompt: '開幕だ！中央を制するのはどっちだ！',
    cpuThinking: 'CPUが考えています…',
    noMovesWarn: '置ける場所がありません',
    passBanner: (playerName) => `${playerName}は置ける場所がないためパスします`,
    confirmLabel: (count) => `このマスに置く（+${count}枚）`,
    confirmButton: 'ここに置く',
    cancelButton: 'とり消す',
    undoButton: '一手もどす',
    nextGameButton: '次の対局へ',
    newGameButton: '新規対局',
    hintToggleOn: 'ヒント表示',
    hintToggleOff: 'ヒント非表示',
    installButton: 'アプリ化',
    offlineBanner: 'オフラインでプレイ中（保存データを使用）',
    swUpdating: '最新版が見つかりました。更新しています…',
    swLatest: '最新バージョンをご利用中です',
    confirmResetText: '現在の対局をリセットして最初から始めますか？',
  },

  // 熱狂的リアルタイム実況セリフ＆音声マッピング（1行表示＋./audio/*.mp3 完全1対1対応）
  commentaryMeta: {
    voice: 'Fenrir',
    language: 'ja-JP',
    model: 'gemini-3.8-flash-tts',
    volume: 0.92,
    cpuAfterVoiceDelayMs: 500,
  },
  commentary: {
    opening: [
      { id: 'opening_01', text: '開幕だ！中央を制するのはどっちだ！', audio: './audio/opening_01.mp3', tone: 'normal' },
      { id: 'opening_02', text: 'いざ尋常に勝負！一手が運命を決める！', audio: './audio/opening_02.mp3', tone: 'normal' },
      { id: 'opening_03', text: '白熱の対局スタート！さあ幕開けだ！', audio: './audio/opening_03.mp3', tone: 'normal' },
      { id: 'opening_04', text: 'さあキックオフ！激戦の火蓋が切られた！', audio: './audio/opening_04.mp3', tone: 'normal' },
      { id: 'opening_05', text: '運命の一局開始！まずは誰が仕掛ける！', audio: './audio/opening_05.mp3', tone: 'normal' },
      { id: 'opening_06', text: '満員の熱気！歴史に残る名勝負の予感！', audio: './audio/opening_06.mp3', tone: 'normal' },
    ],
    early: [
      { id: 'early_01', text: '序盤の攻防！静かに火花が散る！', audio: './audio/early_01.mp3', tone: 'normal' },
      { id: 'early_02', text: '水面下の駆け引き！熱い立ち上がり！', audio: './audio/early_02.mp3', tone: 'normal' },
      { id: 'early_03', text: '布石の争い！主導権を握るのは誰だ！', audio: './audio/early_03.mp3', tone: 'normal' },
      { id: 'early_04', text: '好立ち上がり！鋭い視線が盤面に光る！', audio: './audio/early_04.mp3', tone: 'normal' },
      { id: 'early_05', text: '静かなる闘志！じっくりと形を整える！', audio: './audio/early_05.mp3', tone: 'normal' },
      { id: 'early_06', text: '読み合いが熱い！一手一手が重い序盤戦！', audio: './audio/early_06.mp3', tone: 'normal' },
      { id: 'early_07', text: '中央の覇権争い！緻密な計算が光る！', audio: './audio/early_07.mp3', tone: 'normal' },
      { id: 'early_08', text: 'まだ探り合い！嵐の前の静けさか！', audio: './audio/early_08.mp3', tone: 'normal' },
    ],
    corner: [
      { id: 'corner_01', text: '角を奪取！鉄壁の要塞が誕生だ！', audio: './audio/corner_01.mp3', tone: 'hot' },
      { id: 'corner_02', text: 'ついに角が落ちた！勝負が動くぞ！', audio: './audio/corner_02.mp3', tone: 'hot' },
      { id: 'corner_03', text: '絶好の角確保！ここが大きな分岐点！', audio: './audio/corner_03.mp3', tone: 'hot' },
      { id: 'corner_04', text: '角ゲット！会場のボルテージ急上昇！', audio: './audio/corner_04.mp3', tone: 'hot' },
      { id: 'corner_05', text: 'これぞ勝負手！見事に角を射抜いた！', audio: './audio/corner_05.mp3', tone: 'hot' },
      { id: 'corner_06', text: '痛烈な角確保！盤面が一気に引き締まる！', audio: './audio/corner_06.mp3', tone: 'hot' },
    ],
    cornerMulti: {
      2: [
        { id: 'corner_multi_2', text: '角2つ制圧！王者の風格が漂う！', audio: './audio/corner_multi_2.mp3', tone: 'hot' },
        { id: 'corner_multi_2_b', text: '角2つ確保！鉄壁の布陣が築かれる！', audio: './audio/corner_multi_2_b.mp3', tone: 'hot' },
      ],
      3: [
        { id: 'corner_multi_3', text: '角3つ確保！盤面支配が始まった！', audio: './audio/corner_multi_3.mp3', tone: 'hot' },
        { id: 'corner_multi_3_b', text: '3つの角を独占！圧倒的な優位性だ！', audio: './audio/corner_multi_3_b.mp3', tone: 'hot' },
      ],
      4: [
        { id: 'corner_multi_4', text: '四隅完全制覇！歴史的な完勝ペース！', audio: './audio/corner_multi_4.mp3', tone: 'hot' },
        { id: 'corner_multi_4_b', text: '全4隅を完全制圧！もはや伝説級だ！', audio: './audio/corner_multi_4_b.mp3', tone: 'hot' },
      ],
    },
    megaFlip: [
      { id: 'mega_flip_01', text: '圧巻の大量返し！会場が沸き立つ！', audio: './audio/mega_flip_01.mp3', tone: 'hot' },
      { id: 'mega_flip_02', text: '怒涛の大反転！勢いが止まらない！', audio: './audio/mega_flip_02.mp3', tone: 'hot' },
      { id: 'mega_flip_03', text: '大爆発の猛攻！盤面が燃え上がる！', audio: './audio/mega_flip_03.mp3', tone: 'hot' },
      { id: 'mega_flip_04', text: '衝撃の大逆流！まさに圧巻の一手！', audio: './audio/mega_flip_04.mp3', tone: 'hot' },
      { id: 'mega_flip_05', text: '轟く大反転！会場総立ちのビッグプレー！', audio: './audio/mega_flip_05.mp3', tone: 'hot' },
      { id: 'mega_flip_06', text: '止まらない大連鎖！盤面が一変した！', audio: './audio/mega_flip_06.mp3', tone: 'hot' },
      { id: 'mega_flip_07', text: '特大ホームラン級！豪快に染め上げた！', audio: './audio/mega_flip_07.mp3', tone: 'hot' },
      { id: 'mega_flip_08', text: 'これぞ大逆襲！一気に景色が塗り替わる！', audio: './audio/mega_flip_08.mp3', tone: 'hot' },
    ],
    bigFlip: [
      { id: 'big_flip_01', text: '痛快な連続返し！一気に流れを掴む！', audio: './audio/big_flip_01.mp3', tone: 'warm' },
      { id: 'big_flip_02', text: '鮮やかな反転劇！反撃の狼煙だ！', audio: './audio/big_flip_02.mp3', tone: 'warm' },
      { id: 'big_flip_03', text: '豪快にひっくり返す！攻勢を強める！', audio: './audio/big_flip_03.mp3', tone: 'warm' },
      { id: 'big_flip_04', text: 'ナイス反転！熱い展開が続くぞ！', audio: './audio/big_flip_04.mp3', tone: 'warm' },
      { id: 'big_flip_05', text: '鮮烈な切り返し！見事な反撃の一撃だ！', audio: './audio/big_flip_05.mp3', tone: 'warm' },
      { id: 'big_flip_06', text: 'ぐいっと引き戻す！豪快な連続反転！', audio: './audio/big_flip_06.mp3', tone: 'warm' },
      { id: 'big_flip_07', text: '力強い一手！相手の陣地を突き崩す！', audio: './audio/big_flip_07.mp3', tone: 'warm' },
      { id: 'big_flip_08', text: '冴えわたる読み！綺麗にひっくり返した！', audio: './audio/big_flip_08.mp3', tone: 'warm' },
    ],
    edge: [
      { id: 'edge_01', text: '辺を確保！外側から締め上げる！', audio: './audio/edge_01.mp3', tone: 'warm' },
      { id: 'edge_02', text: '端を取った！じわじわ包囲網が完成！', audio: './audio/edge_02.mp3', tone: 'warm' },
      { id: 'edge_03', text: '壁を奪取！強固なラインを築くぞ！', audio: './audio/edge_03.mp3', tone: 'warm' },
      { id: 'edge_04', text: '端の攻防！有利な形を作ったぞ！', audio: './audio/edge_04.mp3', tone: 'warm' },
      { id: 'edge_05', text: '外周を制圧！堅実かつ鋭い一撃だ！', audio: './audio/edge_05.mp3', tone: 'warm' },
      { id: 'edge_06', text: 'ラインを確保！じわじわ圧をかけるぞ！', audio: './audio/edge_06.mp3', tone: 'warm' },
      { id: 'edge_07', text: '壁際の攻防！実にしぶとい一手が出た！', audio: './audio/edge_07.mp3', tone: 'warm' },
      { id: 'edge_08', text: '端に食い込んだ！盤面が引き締まるぞ！', audio: './audio/edge_08.mp3', tone: 'warm' },
      { id: 'edge_09', text: '外枠キープ！巧みな陣取り合戦だ！', audio: './audio/edge_09.mp3', tone: 'warm' },
    ],
    leadChange: [
      { id: 'lead_change_01', text: '大逆転！ついにリードが入れ替わった！', audio: './audio/lead_change_01.mp3', tone: 'hot' },
      { id: 'lead_change_02', text: 'ここで逆転だ！激アツの展開きたー！', audio: './audio/lead_change_02.mp3', tone: 'hot' },
      { id: 'lead_change_03', text: 'スコア反転！流れが一気に変わったぞ！', audio: './audio/lead_change_03.mp3', tone: 'hot' },
      { id: 'lead_change_04', text: '見事な逆転劇！息をのむシーソー戦！', audio: './audio/lead_change_04.mp3', tone: 'hot' },
      { id: 'lead_change_05', text: 'ついにひっくり返した！ドラマチックだ！', audio: './audio/lead_change_05.mp3', tone: 'hot' },
      { id: 'lead_change_06', text: '怒涛の逆転劇！会場がどよめいている！', audio: './audio/lead_change_06.mp3', tone: 'hot' },
      { id: 'lead_change_07', text: 'リード交代！一瞬も気が抜けないぞ！', audio: './audio/lead_change_07.mp3', tone: 'hot' },
    ],
    pass: [
      { id: 'pass_01', text: '痛恨のパス！連続手番の大チャンス！', audio: './audio/pass_01.mp3', tone: 'pass' },
      { id: 'pass_02', text: '打つ手なし！ここから一気に攻勢か！', audio: './audio/pass_02.mp3', tone: 'pass' },
      { id: 'pass_03', text: 'ここでパス！試合の流れが大きく傾く！', audio: './audio/pass_03.mp3', tone: 'pass' },
      { id: 'pass_04', text: 'なんとパス！波乱の展開がやってきた！', audio: './audio/pass_04.mp3', tone: 'pass' },
      { id: 'pass_05', text: '手が出ない！相手は苦しいパスを選択！', audio: './audio/pass_05.mp3', tone: 'pass' },
      { id: 'pass_06', text: '連続攻撃の絶好機！畳みかけるか！', audio: './audio/pass_06.mp3', tone: 'pass' },
    ],
    endgame: [
      { id: 'endgame_01', text: '最終局面！一手のミスも許されない！', audio: './audio/endgame_01.mp3', tone: 'warm' },
      { id: 'endgame_02', text: '終盤戦突入！クライマックスが来た！', audio: './audio/endgame_02.mp3', tone: 'warm' },
      { id: 'endgame_03', text: '佳境に入る！勝利の女神はどっちに！', audio: './audio/endgame_03.mp3', tone: 'warm' },
      { id: 'endgame_04', text: '残りは僅か！魂を込めた終盤の激突！', audio: './audio/endgame_04.mp3', tone: 'warm' },
      { id: 'endgame_05', text: '極限の集中力！勝利へのカウントダウン！', audio: './audio/endgame_05.mp3', tone: 'warm' },
      { id: 'endgame_06', text: '勝負の時だ！どちらが笑って終えるか！', audio: './audio/endgame_06.mp3', tone: 'warm' },
    ],
    lastMoves: [
      { id: 'last_moves_01', text: '残りわずか！運命のラストスパート！', audio: './audio/last_moves_01.mp3', tone: 'hot' },
      { id: 'last_moves_02', text: '間もなく決着！息をのむ瞬間だ！', audio: './audio/last_moves_02.mp3', tone: 'hot' },
      { id: 'last_moves_03', text: '最後の攻防！一瞬たりとも見逃すな！', audio: './audio/last_moves_03.mp3', tone: 'hot' },
      { id: 'last_moves_04', text: 'クライマックス最高潮！結末は目前だ！', audio: './audio/last_moves_04.mp3', tone: 'hot' },
      { id: 'last_moves_05', text: 'フィナーレ直前！心臓が鳴り止まない！', audio: './audio/last_moves_05.mp3', tone: 'hot' },
      { id: 'last_moves_06', text: '完全決着まであと一歩！全力の一手だ！', audio: './audio/last_moves_06.mp3', tone: 'hot' },
    ],
    closeBattle: [
      { id: 'close_01', text: '完全な互角！一歩も譲らぬ大接戦！', audio: './audio/close_01.mp3', tone: 'warm' },
      { id: 'close_02', text: '差はごくわずか！手に汗握る展開！', audio: './audio/close_02.mp3', tone: 'warm' },
      { id: 'close_03', text: '超接戦！どちらに転ぶかわからない！', audio: './audio/close_03.mp3', tone: 'warm' },
      { id: 'close_04', text: '一進一退！まさに死闘と呼ぶにふさわしい！', audio: './audio/close_04.mp3', tone: 'warm' },
      { id: 'close_05', text: '互角の読み合い！結末が全く読めない！', audio: './audio/close_05.mp3', tone: 'warm' },
      { id: 'close_06', text: '息詰まる接戦！鳥肌が立つ名勝負だ！', audio: './audio/close_06.mp3', tone: 'warm' },
    ],
    dominatingBlack: [
      { id: 'dom_black_01', text: '圧倒的リード！黒の独壇場だ！', audio: './audio/dom_black_01.mp3', tone: 'warm' },
      { id: 'dom_black_02', text: '黒が快走！手がつけられないぞ！', audio: './audio/dom_black_02.mp3', tone: 'warm' },
      { id: 'dom_black_03', text: '黒の猛攻が止まらない！盤面を席巻中！', audio: './audio/dom_black_03.mp3', tone: 'warm' },
      { id: 'dom_black_04', text: '盤面は黒一色か！圧倒的な強さだ！', audio: './audio/dom_black_04.mp3', tone: 'warm' },
      { id: 'dom_black_05', text: '黒が完全主導権！王道を行く展開だ！', audio: './audio/dom_black_05.mp3', tone: 'warm' },
    ],
    dominatingWhite: [
      { id: 'dom_white_01', text: '圧倒的リード！白の独壇場だ！', audio: './audio/dom_white_01.mp3', tone: 'warm' },
      { id: 'dom_white_02', text: '白が快走！手がつけられないぞ！', audio: './audio/dom_white_02.mp3', tone: 'warm' },
      { id: 'dom_white_03', text: '白の猛攻が止まらない！盤面を席巻中！', audio: './audio/dom_white_03.mp3', tone: 'warm' },
      { id: 'dom_white_04', text: '盤面は白一色か！圧倒的な強さだ！', audio: './audio/dom_white_04.mp3', tone: 'warm' },
      { id: 'dom_white_05', text: '白が完全主導権！王道を行く展開だ！', audio: './audio/dom_white_05.mp3', tone: 'warm' },
    ],
    aheadBlack: [
      { id: 'ahead_black_01', text: '黒がリード！優位に試合を進める！', audio: './audio/ahead_black_01.mp3', tone: 'normal' },
      { id: 'ahead_black_02', text: '流れは黒！さらに差を広げるか！', audio: './audio/ahead_black_02.mp3', tone: 'normal' },
      { id: 'ahead_black_03', text: '黒が一歩リード！着実に押し込むぞ！', audio: './audio/ahead_black_03.mp3', tone: 'normal' },
      { id: 'ahead_black_04', text: '好調の黒！安定感ある試合運びだ！', audio: './audio/ahead_black_04.mp3', tone: 'normal' },
      { id: 'ahead_black_05', text: '主導権は黒！白の反撃を許さないか！', audio: './audio/ahead_black_05.mp3', tone: 'normal' },
    ],
    aheadWhite: [
      { id: 'ahead_white_01', text: '白がリード！優位に試合を進める！', audio: './audio/ahead_white_01.mp3', tone: 'normal' },
      { id: 'ahead_white_02', text: '流れは白！さらに差を広げるか！', audio: './audio/ahead_white_02.mp3', tone: 'normal' },
      { id: 'ahead_white_03', text: '白が一歩リード！着実に押し込むぞ！', audio: './audio/ahead_white_03.mp3', tone: 'normal' },
      { id: 'ahead_white_04', text: '好調の白！安定感ある試合運びだ！', audio: './audio/ahead_white_04.mp3', tone: 'normal' },
      { id: 'ahead_white_05', text: '主導権は白！黒の反撃を許さないか！', audio: './audio/ahead_white_05.mp3', tone: 'normal' },
    ],
    normal: [
      { id: 'normal_01', text: '鋭い一手！盤面がまた大きく動く！', audio: './audio/normal_01.mp3', tone: 'normal' },
      { id: 'normal_02', text: '見事な読み合い！次の一手が鍵だ！', audio: './audio/normal_02.mp3', tone: 'normal' },
      { id: 'normal_03', text: '着実な一手！熱い駆け引きが続く！', audio: './audio/normal_03.mp3', tone: 'normal' },
      { id: 'normal_04', text: '緊張感マックス！次は何が起きるのか！', audio: './audio/normal_04.mp3', tone: 'normal' },
      { id: 'normal_05', text: '間合いを図る一手！底知れぬ戦略だ！', audio: './audio/normal_05.mp3', tone: 'normal' },
      { id: 'normal_06', text: '巧みな石運び！静かに圧力を高める！', audio: './audio/normal_06.mp3', tone: 'normal' },
      { id: 'normal_07', text: 'ここでその一手！実に面白い展開だ！', audio: './audio/normal_07.mp3', tone: 'normal' },
      { id: 'normal_08', text: '冴えた感覚！次の布石が活きてくる！', audio: './audio/normal_08.mp3', tone: 'normal' },
      { id: 'normal_09', text: 'ハイレベルな攻防！一瞬たりとも緩めない！', audio: './audio/normal_09.mp3', tone: 'normal' },
    ],
    undo: [
      { id: 'undo_01', text: '一手戻した！ここから反撃開始だ！', audio: './audio/undo_01.mp3', tone: 'normal' },
      { id: 'undo_02', text: '仕切り直し！次こそ最善手を打てるか！', audio: './audio/undo_02.mp3', tone: 'normal' },
      { id: 'undo_03', text: '流れを巻き戻す！冷静な一手を狙うぞ！', audio: './audio/undo_03.mp3', tone: 'normal' },
      { id: 'undo_04', text: 'チャンスを再構築！攻め筋を見極める！', audio: './audio/undo_04.mp3', tone: 'normal' },
    ],
    gameOver: {
      blackWin: [
        { id: 'end_black_01', text: '決着！黒が熱戦を制して勝利！', audio: './audio/end_black_01.mp3', tone: 'hot' },
        { id: 'end_black_02', text: '試合終了！見事、黒の堂々たる勝利！', audio: './audio/end_black_02.mp3', tone: 'hot' },
        { id: 'end_black_03', text: '黒が逃げ切った！素晴らしい名勝負だ！', audio: './audio/end_black_03.mp3', tone: 'hot' },
        { id: 'end_black_04', text: '勝者は黒！堂々たるフィニッシュだ！', audio: './audio/end_black_04.mp3', tone: 'hot' },
      ],
      whiteWin: [
        { id: 'end_white_01', text: '決着！白が熱戦を制して勝利！', audio: './audio/end_white_01.mp3', tone: 'hot' },
        { id: 'end_white_02', text: '試合終了！見事、白の堂々たる勝利！', audio: './audio/end_white_02.mp3', tone: 'hot' },
        { id: 'end_white_03', text: '白が逃げ切った！素晴らしい名勝負だ！', audio: './audio/end_white_03.mp3', tone: 'hot' },
        { id: 'end_white_04', text: '勝者は白！堂々たるフィニッシュだ！', audio: './audio/end_white_04.mp3', tone: 'hot' },
      ],
      draw: [
        { id: 'end_draw_01', text: 'なんという接戦！堂々の引き分けだ！', audio: './audio/end_draw_01.mp3', tone: 'warm' },
        { id: 'end_draw_02', text: '激闘の末に引き分け！拍手喝采だ！', audio: './audio/end_draw_02.mp3', tone: 'warm' },
        { id: 'end_draw_03', text: '実力伯仲のドロー！どちらも天晴れだ！', audio: './audio/end_draw_03.mp3', tone: 'warm' },
        { id: 'end_draw_04', text: '決着つかずの引き分け！極上の死闘だ！', audio: './audio/end_draw_04.mp3', tone: 'warm' },
      ],
    },
  },

  // ルール説明カード（モーダル表示用）
  ruleNotes: [
    {
      title: '1. 2回タップで確定',
      body: '1回目のタップでそのマスを仮選択し、ひっくり返せるコマを金色でプレビュー表示します。同じマスをもう一度タップ（または「ここに置く」ボタン）で確定します。',
    },
    {
      title: '2. 別のマスを選ぶ・とり消す',
      body: '仮選択中に別の置けるマスをタップすると選択先が切り替わります。空いた関係ないマスや「とり消す」を押すと仮選択を解除できます。',
    },
    {
      title: '3. 基本ルール',
      body: '自分のコマで相手のコマを縦・横・斜めに挟むと自分の色にひっくり返せます。置ける場所がない場合は自動的にパスになり、最終的にコマの数が多い方が勝ちです。',
    },
    {
      title: '4. 一手もどす・自動保存',
      body: 'CPU対戦時のみ「一手もどす」で一手前の自分の手番へ戻せます（二人対戦では使用できません）。対局の途中経過やCPU戦績は端末に自動保存されます。',
    },
  ],

  // 演出・アニメーション設定（詳細は doc/realistic_flame_rendering.md 参照）
  fx: {
    flameMinFlips: 3,
    bigFlameMinFlips: 5,
    flameStepMs: 68,
    bigFlameStepMs: 56,
    beamDurationMs: 1650,
    edgeDurationMs: 880,
    confettiCount: 48,
    sparkleCount: 10,
    flame: {
      burstParticles: 28,
      emitDurationSec: 0.28,
      smokeCount: 4,
      emberCount: 8,
      buoyancy: 95,
      turbulence: 85,
      sizeScale: 0.62,
      lifeMin: 0.28,
      lifeMax: 0.46,
      riseSpeedMin: 0.38,
      riseSpeedMax: 0.78,
    },
    firePillar: {
      burstParticles: 52,
      emitDurationSec: 0.40,
      smokeCount: 7,
      emberCount: 16,
      buoyancy: 165,
      turbulence: 125,
      sizeScale: 0.78,
      lifeMin: 0.36,
      lifeMax: 0.62,
      riseSpeedMin: 0.64,
      riseSpeedMax: 1.28,
    },
    heavenlyBeam: {
      durationSec: 2.05,
      shaftCount: 6,
      bonusShaftPerCorner: 1,
      dustCount: 28,
      bonusDustPerCorner: 10,
      veilAlpha: 0.24,
    },
    multiAxisMinAxes: 2,
    endgameThresholdEmpty: 12,
    cellGlowDurationMs: 780,
    edgeSealDurationSec: 0.78,
    sweepDurationSec: 0.42,
    leadChangeDurationMs: 1050,
    endgamePulseDurationMs: 1450,
    passRippleDurationMs: 900,
  },

  // Web Audio API 物理モデリング音響パラメータ（詳細は doc/reversi_audio_synthesis.md 参照）
  soundPresets: {
    room: {
      irDurationSec: 0.048,
      earlyReflectionCount: 10,
      wetGain: 0.19,
      dryGain: 0.92,
    },
    select: {
      // 指先がコマ／盤へ軽く触れる控えめな木のタップ音
      noiseFreq: 1950,
      noiseDecay: 0.012,
      noiseGain: 0.11,
      bodyStart: 310,
      bodyEnd: 170,
      bodyDecay: 0.032,
      bodyGain: 0.09,
      modes: [
        { freq: 980, q: 18, gain: 0.045, decay: 0.018 },
        { freq: 1620, q: 22, gain: 0.03, decay: 0.014 },
      ],
    },
    cancel: {
      // 仮選択解除の柔らかい減衰タップ
      noiseFreq: 1450,
      noiseDecay: 0.014,
      noiseGain: 0.075,
      bodyStart: 250,
      bodyEnd: 135,
      bodyDecay: 0.036,
      bodyGain: 0.07,
      modes: [
        { freq: 720, q: 14, gain: 0.035, decay: 0.02 },
      ],
    },
    place: {
      // コマを盤に「ストン・パチッ」と据える音（モーダル共振＋盤ボディ＋微小二度打ち）
      masterGain: 0.85,
      pitchJitter: 0.04,
      transientHighpass: 2400,
      transientDecay: 0.011,
      transientGain: 0.56,
      bodyStart: 192,
      bodyEnd: 88,
      bodyDecay: 0.068,
      bodyGain: 0.42,
      bodyLowpass: 620,
      modes: [
        { freq: 1180, q: 26, gain: 0.18, decay: 0.032 },
        { freq: 1920, q: 36, gain: 0.25, decay: 0.028 },
        { freq: 2980, q: 42, gain: 0.16, decay: 0.022 },
        { freq: 4350, q: 32, gain: 0.09, decay: 0.016 },
      ],
      bounces: [
        { delaySec: 0.017, gainScale: 0.27, pitchScale: 1.04 },
        { delaySec: 0.031, gainScale: 0.095, pitchScale: 1.08 },
      ],
    },
    flip: {
      // コマを裏返して着地する軽快な「チッ・カチッ」音（擦れ音＋高めモーダル＋微小バウンス）
      masterGain: 0.62,
      pitchJitter: 0.055,
      scrapeFreq: 2850,
      scrapeQ: 2.2,
      scrapeDuration: 0.014,
      scrapeGain: 0.09,
      transientHighpass: 2900,
      transientDecay: 0.009,
      transientGain: 0.44,
      bodyStart: 242,
      bodyEnd: 118,
      bodyDecay: 0.04,
      bodyGain: 0.2,
      bodyLowpass: 780,
      modes: [
        { freq: 1480, q: 32, gain: 0.15, decay: 0.024 },
        { freq: 2360, q: 44, gain: 0.22, decay: 0.021 },
        { freq: 3480, q: 46, gain: 0.15, decay: 0.017 },
        { freq: 5100, q: 30, gain: 0.075, decay: 0.013 },
      ],
      bounces: [
        { delaySec: 0.013, gainScale: 0.24, pitchScale: 1.05 },
        { delaySec: 0.024, gainScale: 0.08, pitchScale: 1.1 },
      ],
    },
    pass: { freq: 300, endFreq: 225, duration: 0.22, gain: 0.065, type: 'sine' },
    win:  { notes: [523.25, 659.25, 783.99, 1046.5], step: 0.11, gain: 0.085 },
    lose: { notes: [392.0, 349.23, 311.13], step: 0.15, gain: 0.075 },
    draw: { notes: [440.0, 523.25, 440.0], step: 0.14, gain: 0.065 },
    edgeGlint: { notes: [880.0, 1318.5], step: 0.06, gain: 0.035 },
    cornerChime: { notes: [659.25, 987.77, 1318.51, 1567.98], step: 0.07, gain: 0.055 },
    flameWhoosh: { startFreq: 260, peakFreq: 860, endFreq: 220, duration: 0.34, gain: 0.09 },
    megaFlameWhoosh: { startFreq: 190, peakFreq: 1120, endFreq: 180, duration: 0.56, gain: 0.13 },
    leadChange: { notes: [440.0, 554.37, 659.25, 880.0], step: 0.055, gain: 0.052 },
    endgamePulse: { freq: 146.83, endFreq: 138.59, duration: 0.65, gain: 0.085, type: 'triangle' },
    multiAxisSweep: { notes: [587.33, 880.0, 1174.66], step: 0.04, gain: 0.032 },
  },

  // 観客の歓声・会場ボルテージ設定（実声ベースMP3 / 常時ノイズなし・詳細は doc/crowd_cheering_design.md 参照）
  crowd: {
    masterVolume: 0.78,
    duckRatio: 0.62, // 実況ボイス再生中は約 -4.1dB 減衰させて声を明瞭化
    duckAttackSec: 0.08,
    duckReleaseSec: 0.42,
    closeBattleDiff: 4,
    closeBattleBoost: 1.18,
    cheerMinFlips: 4, // 大量返し歓声の最小枚数（4枚＝bigFlipCheer / 5枚以上＝megaFlipRoar）
    samples: {
      cheer: './audio/crowd_cheer.mp3',
      roar:  './audio/crowd_roar.mp3',
      win:   './audio/crowd_win.mp3',
    },
    stages: {
      opening: { gainScale: 0.78, cutoffScale: 0.95 },
      early:   { gainScale: 0.72, cutoffScale: 0.88 },
      mid:     { gainScale: 0.88, cutoffScale: 0.98 },
      endgame: { gainScale: 1.04, cutoffScale: 1.06 },
      climax:  { gainScale: 1.18, cutoffScale: 1.12 },
      finish:  { gainScale: 1.12, cutoffScale: 1.10 },
    },
    reactions: {
      openingCheer:   { sample: 'cheer', gain: 0.56, rate: 1.00, cutoffHz: 3200, fadeIn: 0.06, fadeOut: 0.48, maxDur: 2.1, ignoreStage: true },
      bigFlipCheer:   { sample: 'cheer', gain: 0.68, rate: 1.04, cutoffHz: 3600, fadeIn: 0.04, fadeOut: 0.50 },
      megaFlipRoar:   { sample: 'roar',  gain: 0.84, rate: 1.02, cutoffHz: 3800, fadeIn: 0.04, fadeOut: 0.65 },
      cornerRoar:     { sample: 'roar',  gain: 0.92, rate: 1.05, cutoffHz: 4000, fadeIn: 0.03, fadeOut: 0.72 },
      leadChangeRoar: { sample: 'roar',  gain: 0.80, rate: 1.00, cutoffHz: 3700, fadeIn: 0.04, fadeOut: 0.62 },
      passGasp:       { sample: 'cheer', gain: 0.52, rate: 0.78, cutoffHz: 1550, fadeIn: 0.05, fadeOut: 0.55, maxDur: 1.9 },
      endgameSwell:   { sample: 'roar',  gain: 0.72, rate: 0.96, cutoffHz: 3400, fadeIn: 0.08, fadeOut: 0.70 },
      finishWin:      { sample: 'win',   gain: 0.98, rate: 1.00, cutoffHz: 4200, fadeIn: 0.04, fadeOut: 0.95, ignoreStage: true },
      finishLoss:     { sample: 'cheer', gain: 0.58, rate: 0.76, cutoffHz: 1600, fadeIn: 0.06, fadeOut: 0.85, ignoreStage: true },
      finishDraw:     { sample: 'roar',  gain: 0.82, rate: 0.98, cutoffHz: 3600, fadeIn: 0.05, fadeOut: 0.85, ignoreStage: true },
    },
  },
};
