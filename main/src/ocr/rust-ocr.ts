/**
 * 內建辨識模型(Rust 模組 `native/ocr`,PP-OCRv6):一個模型同時讀繁中與英文,不需要 Windows 語言包,也不經過 PowerShell。
 * 只在子行程用(`ocr-worker.ts`)。檔案由 `scripts/build-ocr.mjs` 放在 `main/dist/ocr/`、安裝版在 `resources/ocr/`。
 * 只能用可抹除的 TS 語法(樣本腳本以 Node 直接匯入)。
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import type { OcrOpened } from './ocr-serve'
import type { OcrLine } from './WinOcr'

interface NativeOcr { recognize: (image: Buffer) => { w: number, h: number, lines: Array<Omit<OcrLine, 'words'>> } }
interface NativeModule { Ocr: new (det: Buffer, rec: Buffer, yml: string, threads: number, maxSide: number) => NativeOcr }

/** 偵測文字位置時長邊縮到多少像素(逐行讀字仍用原圖);1600 記憶體多 120 MB、全畫面 CPU 近兩倍,結果相同 */
const MAX_SIDE = 1280

/** 遊戲同時在跑,最多用四分之一的核心、不超過 4 */
export const ocrThreads = (cores = os.availableParallelism()): number => Math.max(1, Math.min(4, Math.floor(cores / 4)))

/**
 * 模型偶爾把繁體字讀成簡體(實測「减少」「辅助」)→ 換回繁體。對照由遊戲繁中用字產生(Windows 的繁轉簡函式反查);
 * 遊戲本來就在用的字(斗篷的「斗」、占、游…)不轉。
 */
const SIMPLIFIED = '万与专业丛东丝丢两严丧个丰临为丽举义乌乐习书乱争云亘亚产亲亵仅从仪们价众优会伟传伤伦伪体余佣侠侣侥侧债偿储兰关兴兹养兽内冈写军冲决况冻净凉减凑凛几凯凶击凿划则刚创删别剂剐剑剥剧务动励劲势匀区华协单卢卫却历压厌双变叠号叹吓启呐员咏咸响哑唤啮啸喷团园围国图圆圣场坏块坚坛坠垄垒垫埚墙壮声壳处备够头夹夺奋奖奥妇娴学宁宝实宠审宽宾对寻导寿将尔尘尝尧尽层届属岭峡巅币师帜带并广庄库应庙废开异弃弑张弥弯弹强归当录彻径忆忧怀态怅怜总恋恒恳恶悦悬悯惊惧惨惩惫愤愿慑戏战户扑扞执扩扫扰抛抢护报担拥拦择挡挣挥损捡换据掷摆摇撑敌数斩断无旧时显晒晓晕暂术朴机杀杂权杆杠条来杰极构枪枭标栏树栖栗样档桨桩梦楼槛横欢欧歼残殒毁毡气汇汉汤汹沟没泄泽洁浅浆测浓涂涌涟涡润涩渊渎渐渗温湾湿溃溅滚滞满滥潜灭灵灾灿炉炖点炼烁烂烛烟烦烧烬热焕爱牵牺状狞独狭狮狱猎猪猫献玛环现玺琼瓮电画畅疗疯痪瘫癫盖盗盘着矿砖砺础确碍磷礼祷祸离种积称秽税稳窃竞笼筑筝签简篮类紧红纤约级纪纫纯纱纳纵纷纸纹线练组细织终绊经绑绒结绕绘给络绝统绣绩续绮绯绳维绷绸综绽绿缀缅缇缓缕编缘缚缝缠缩缰罗罚羁耸联肠肤肾肿胁胆胜胫脉脏脑脓脚脱脸腾艳艺节苍苏荆荡荣荨药莱获萝萨蓝蔷虚虫蚀蛮蜕蜡补衬袭装见观规视觉觐触誉计订认让训议讯记许论设证诅识诈词试诘诚诞诡该诫语误诱诲说请诸诺读调谋谐谕谜谢谨谭谱谴谵贝负贡财责贤败货质贩贪贫贬贯贴贵贸费贼赋赌赎赏赐赖赛赠赢跃践踪躏躯车轨转轭轮轰轴轻载较辅辉辐输辫边达迁过迈运还这进远违连迟迹适选递遗遥邻酿采释针钉钝钟钢钥钩钳钻铁铆铐铜铠铭银铸锁锋锐错锚锡锢锤锥锭键锯锻镀镇镐镖镜镞镣镯镰镶长门闪闭问闲间闹阀阔队阳阴阵阶际陈陨险随隐难雾静韧韵页顶项顺顽顾顿颂预颅领频颗题颚额颠颤风飑飞饮饰饱饲饶饿馔马驭驯驱驳驻驾骄验骑骗骤髅魇鲁鲜鳏鳞鸟鸡鸣鸦鹅鹰麦麽黄齐齿龙发复须'
const TRADITIONAL = '萬與專業叢東絲丟兩嚴喪個豐臨為麗舉義烏樂習書亂爭雲亙亞產親褻僅從儀們價眾優會偉傳傷倫偽體餘傭俠侶僥側債償儲蘭關興茲養獸內岡寫軍衝決況凍淨涼減湊凜幾凱兇擊鑿劃則剛創刪別劑剮劍剝劇務動勵勁勢勻區華協單盧衛卻歷壓厭雙變疊號嘆嚇啟吶員詠鹹響啞喚嚙嘯噴團園圍國圖圓聖場壞塊堅壇墜壟壘墊堝牆壯聲殼處備夠頭夾奪奮獎奧婦嫻學寧寶實寵審寬賓對尋導壽將爾塵嘗堯盡層屆屬嶺峽巔幣師幟帶並廣莊庫應廟廢開異棄弒張瀰彎彈強歸當錄徹徑憶憂懷態悵憐總戀恆懇惡悅懸憫驚懼慘懲憊憤願懾戲戰戶撲捍執擴掃擾拋搶護報擔擁攔擇擋掙揮損撿換據擲擺搖撐敵數斬斷無舊時顯曬曉暈暫術樸機殺雜權桿槓條來傑極構槍梟標欄樹棲慄樣檔槳樁夢樓檻橫歡歐殲殘殞毀氈氣匯漢湯洶溝沒洩澤潔淺漿測濃塗湧漣渦潤澀淵瀆漸滲溫灣濕潰濺滾滯滿濫潛滅靈災燦爐燉點煉爍爛燭煙煩燒燼熱煥愛牽犧狀獰獨狹獅獄獵豬貓獻瑪環現璽瓊甕電畫暢療瘋瘓癱癲蓋盜盤著礦磚礪礎確礙燐禮禱禍離種積稱穢稅穩竊競籠築箏籤簡籃類緊紅纖約級紀紉純紗納縱紛紙紋線練組細織終絆經綁絨結繞繪給絡絕統繡績續綺緋繩維繃綢綜綻綠綴緬緹緩縷編緣縛縫纏縮韁羅罰羈聳聯腸膚腎腫脅膽勝脛脈臟腦膿腳脫臉騰豔藝節蒼甦荊盪榮蕁藥萊獲蘿薩藍薔虛蟲蝕蠻蛻蠟補襯襲裝見觀規視覺覲觸譽計訂認讓訓議訊記許論設證詛識詐詞試詰誠誕詭該誡語誤誘誨說請諸諾讀調謀諧諭謎謝謹譚譜譴譫貝負貢財責賢敗貨質販貪貧貶貫貼貴貿費賊賦賭贖賞賜賴賽贈贏躍踐蹤躪軀車軌轉軛輪轟軸輕載較輔輝輻輸辮邊達遷過邁運還這進遠違連遲跡適選遞遺遙鄰釀採釋針釘鈍鐘鋼鑰鉤鉗鑽鐵鉚銬銅鎧銘銀鑄鎖鋒銳錯錨錫錮錘錐錠鍵鋸鍛鍍鎮鎬鏢鏡鏃鐐鐲鐮鑲長門閃閉問閒間鬧閥闊隊陽陰陣階際陳隕險隨隱難霧靜韌韻頁頂項順頑顧頓頌預顱領頻顆題顎額顛顫風颮飛飲飾飽飼饒餓饌馬馭馴驅駁駐駕驕驗騎騙驟髏魘魯鮮鰥鱗鳥雞鳴鴉鵝鷹麥麼黃齊齒龍發復須'
const TRAD = new Map(Array.from(SIMPLIFIED, (c, i) => [c, TRADITIONAL[i]]))
export const toTraditional = (s: string): string => s.replace(/[\u4e00-\u9fff]/g, c => TRAD.get(c) ?? c)

/**
 * 模型框的字四周多留一圈(行高約 1.3 倍),分組與找面板看的是行距 ÷ 行高、數值照 Windows OCR 的框調的 → 收緊成貼著字。
 * 比例取自全部截圖樣本兩種框高的中位數。
 */
const TIGHT = 0.77
export function tighten<T extends { x: number, y: number, w: number, h: number }> (l: T): T {
  const pad = l.h * (1 - TIGHT) / 2
  const side = Math.min(pad, l.w / 4)
  return { ...l, x: l.x + side, y: l.y + pad, w: l.w - side * 2, h: l.h - pad * 2 }
}

/** `engineDir`:`exile-ocr.node` 在別的資料夾(舊 CPU 用的引擎);模型一律在 `dir` */
export function openRustOcr (wanted: string, dir: string, engineDir = dir): OcrOpened {
  const threads = ocrThreads()
  process.env.RAYON_NUM_THREADS = String(threads)
  // 不和遊戲搶 CPU
  try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL) } catch {} // 設不了就照一般優先權跑,不影響辨識,刻意忽略
  const native = createRequire(path.join(engineDir, 'x.js'))('./exile-ocr.node') as NativeModule
  const file = (name: string): Buffer => readFileSync(path.join(dir, name))
  const ocr = new native.Ocr(file('det.onnx'), file('rec.onnx'), file('rec.yml').toString('utf8'), threads, MAX_SIDE)
  return {
    langs: ['zh-Hant-TW', 'en-US'],
    maxDim: 10_000,
    // 模型自己會縮放,先放大只是多花時間
    maxScale: 1,
    engine: {
      lang: wanted,
      recognize: async (image) => {
        const r = ocr.recognize(image)
        return { ...r, lines: r.lines.map(l => ({ ...tighten(l), text: toTraditional(l.text) })) }
      }
    }
  }
}
