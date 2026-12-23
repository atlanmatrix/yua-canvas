import {
  evaluateSpotlightCalc,
  isKnownUnitToken,
  parseConversionQuery,
} from "./spotlightTools";
import { readToolCache, saveToolCache, toolJson } from "./toolData";

export type SpotlightPlace = {
  name: string;
  displayName: string;
  country?: string;
  admin1?: string;
  latitude: number;
  longitude: number;
};

type BuiltinPlaceEntry = {
  name: string;
  country: string;
  admin1?: string;
  lat: number;
  lon: number;
  aliases: string[];
};

const BUILTIN_PLACES: BuiltinPlaceEntry[] = [
  // China major cities
  { name: "北京", country: "中国", lat: 39.9042, lon: 116.4074, aliases: ["北京", "beijing", "bj", "pek", "bjs"] },
  { name: "上海", country: "中国", lat: 31.2304, lon: 121.4737, aliases: ["上海", "shanghai", "sh", "sha", "pvg"] },
  { name: "深圳", country: "中国", lat: 22.5431, lon: 114.0579, aliases: ["深圳", "shenzhen", "sz", "szx"] },
  { name: "广州", country: "中国", lat: 23.1291, lon: 113.2644, aliases: ["广州", "guangzhou", "gz", "can"] },
  { name: "杭州", country: "中国", lat: 30.2741, lon: 120.1551, aliases: ["杭州", "hangzhou", "hz", "hgh"] },
  { name: "成都", country: "中国", lat: 30.5728, lon: 104.0668, aliases: ["成都", "chengdu", "cd", "ctu", "tfu"] },
  { name: "重庆", country: "中国", lat: 29.4316, lon: 106.9123, aliases: ["重庆", "chongqing", "cq", "ckg"] },
  { name: "武汉", country: "中国", lat: 30.5928, lon: 114.3055, aliases: ["武汉", "wuhan", "wh", "wuh"] },
  { name: "南京", country: "中国", lat: 32.0603, lon: 118.7969, aliases: ["南京", "nanjing", "nj", "nkg"] },
  { name: "西安", country: "中国", lat: 34.3416, lon: 108.9398, aliases: ["西安", "xian", "xi'an", "xa", "xiy"] },
  { name: "苏州", country: "中国", lat: 31.2989, lon: 120.5853, aliases: ["苏州", "suzhou"] },
  { name: "天津", country: "中国", lat: 39.3434, lon: 117.3616, aliases: ["天津", "tianjin", "tj", "tsn"] },
  { name: "长沙", country: "中国", lat: 28.2282, lon: 112.9388, aliases: ["长沙", "changsha", "cs", "csx"] },
  { name: "青岛", country: "中国", lat: 36.0671, lon: 120.3826, aliases: ["青岛", "qingdao", "qd", "tao"] },
  { name: "厦门", country: "中国", lat: 24.4798, lon: 118.0894, aliases: ["厦门", "xiamen", "xm", "xmn"] },
  { name: "宁波", country: "中国", lat: 29.8683, lon: 121.544, aliases: ["宁波", "ningbo", "nb", "ngb"] },
  { name: "合肥", country: "中国", lat: 31.8206, lon: 117.2272, aliases: ["合肥", "hefei", "hf", "hfe"] },
  { name: "郑州", country: "中国", lat: 34.7466, lon: 113.6253, aliases: ["郑州", "zhengzhou", "zz", "cgo"] },
  { name: "福州", country: "中国", lat: 26.0745, lon: 119.2965, aliases: ["福州", "fuzhou", "fz", "foc"] },
  { name: "济南", country: "中国", lat: 36.6512, lon: 117.1201, aliases: ["济南", "jinan", "jn", "tna"] },
  { name: "沈阳", country: "中国", lat: 41.8057, lon: 123.4315, aliases: ["沈阳", "shenyang", "sy", "she"] },
  { name: "大连", country: "中国", lat: 38.914, lon: 121.6147, aliases: ["大连", "dalian", "dl", "dlc"] },
  { name: "哈尔滨", country: "中国", lat: 45.8038, lon: 126.535, aliases: ["哈尔滨", "harbin", "hrb"] },
  { name: "长春", country: "中国", lat: 43.8171, lon: 125.3235, aliases: ["长春", "changchun", "cgq"] },
  { name: "昆明", country: "中国", lat: 24.8801, lon: 102.8329, aliases: ["昆明", "kunming", "km", "kmg"] },
  { name: "贵阳", country: "中国", lat: 26.647, lon: 106.6302, aliases: ["贵阳", "guiyang", "gy", "kwe"] },
  { name: "南宁", country: "中国", lat: 22.817, lon: 108.3665, aliases: ["南宁", "nanning", "nn", "nng"] },
  { name: "海口", country: "中国", lat: 20.044, lon: 110.1999, aliases: ["海口", "haikou", "hak"] },
  { name: "三亚", country: "中国", lat: 18.2528, lon: 109.5119, aliases: ["三亚", "sanya", "syx"] },
  { name: "珠海", country: "中国", lat: 22.271, lon: 113.5767, aliases: ["珠海", "zhuhai", "zh", "zuh"] },
  { name: "东莞", country: "中国", lat: 23.0207, lon: 113.7518, aliases: ["东莞", "dongguan", "dg"] },
  { name: "佛山", country: "中国", lat: 23.0215, lon: 113.1214, aliases: ["佛山", "foshan", "fs"] },
  { name: "无锡", country: "中国", lat: 31.4912, lon: 120.3119, aliases: ["无锡", "wuxi", "wx"] },
  { name: "常州", country: "中国", lat: 31.8112, lon: 119.9741, aliases: ["常州", "changzhou"] },
  { name: "南昌", country: "中国", lat: 28.682, lon: 115.8579, aliases: ["南昌", "nanchang", "nc", "khn"] },
  { name: "太原", country: "中国", lat: 37.8706, lon: 112.5489, aliases: ["太原", "taiyuan", "tyn"] },
  { name: "石家庄", country: "中国", lat: 38.0428, lon: 114.5149, aliases: ["石家庄", "shijiazhuang", "sjz", "sjw"] },
  { name: "兰州", country: "中国", lat: 36.0611, lon: 103.8343, aliases: ["兰州", "lanzhou", "lhw"] },
  { name: "乌鲁木齐", country: "中国", lat: 43.8256, lon: 87.6168, aliases: ["乌鲁木齐", "urumqi", "wlmq", "urc"] },
  { name: "拉萨", country: "中国", lat: 29.652, lon: 91.1721, aliases: ["拉萨", "lhasa", "lasa", "lxa"] },
  { name: "呼和浩特", country: "中国", lat: 40.8414, lon: 111.7519, aliases: ["呼和浩特", "hohhot", "hhht", "het"] },
  { name: "银川", country: "中国", lat: 38.4872, lon: 106.2309, aliases: ["银川", "yinchuan", "inc"] },
  { name: "西宁", country: "中国", lat: 36.6171, lon: 101.7782, aliases: ["西宁", "xining", "xnn"] },
  { name: "温州", country: "中国", lat: 27.9943, lon: 120.6994, aliases: ["温州", "wenzhou", "wnz"] },
  { name: "烟台", country: "中国", lat: 37.4638, lon: 121.4479, aliases: ["烟台", "yantai", "ynt"] },
  { name: "泉州", country: "中国", lat: 24.8741, lon: 118.6757, aliases: ["泉州", "quanzhou", "jjn"] },
  { name: "桂林", country: "中国", lat: 25.274, lon: 110.299, aliases: ["桂林", "guilin", "kwl"] },
  { name: "丽江", country: "中国", lat: 26.855, lon: 100.2277, aliases: ["丽江", "lijiang", "ljg"] },
  { name: "大理", country: "中国", lat: 25.6065, lon: 100.2676, aliases: ["大理", "dali", "dlu"] },
  { name: "香港", country: "中国", lat: 22.3193, lon: 114.1694, aliases: ["香港", "hong kong", "hongkong", "hk", "hkg"] },
  { name: "澳门", country: "中国", lat: 22.1987, lon: 113.5439, aliases: ["澳门", "macau", "macao", "mo", "mfm"] },
  { name: "台北", country: "中国台湾", lat: 25.033, lon: 121.5654, aliases: ["台北", "臺北", "taipei", "tpe"] },
  { name: "高雄", country: "中国台湾", lat: 22.6273, lon: 120.3014, aliases: ["高雄", "kaohsiung", "khh"] },

  // Asia-Pacific
  { name: "新加坡", country: "Singapore", lat: 1.3521, lon: 103.8198, aliases: ["新加坡", "singapore", "sg", "sin"] },
  { name: "东京", country: "Japan", lat: 35.6762, lon: 139.6503, aliases: ["东京", "tokyo", "tyo", "nrt", "hnd"] },
  { name: "大阪", country: "Japan", lat: 34.6937, lon: 135.5023, aliases: ["大阪", "osaka", "osa", "kix"] },
  { name: "京都", country: "Japan", lat: 35.0116, lon: 135.7681, aliases: ["京都", "kyoto"] },
  { name: "福冈", country: "Japan", lat: 33.5902, lon: 130.4017, aliases: ["福冈", "fukuoka", "fuk"] },
  { name: "札幌", country: "Japan", lat: 43.0618, lon: 141.3545, aliases: ["札幌", "sapporo", "cts"] },
  { name: "横滨", country: "Japan", lat: 35.4437, lon: 139.638, aliases: ["横滨", "yokohama"] },
  { name: "首尔", country: "South Korea", lat: 37.5665, lon: 126.978, aliases: ["首尔", "seoul", "sel", "icn"] },
  { name: "釜山", country: "South Korea", lat: 35.1796, lon: 129.0756, aliases: ["釜山", "busan", "pus"] },
  { name: "曼谷", country: "Thailand", lat: 13.7563, lon: 100.5018, aliases: ["曼谷", "bangkok", "bkk"] },
  { name: "清迈", country: "Thailand", lat: 18.7883, lon: 98.9853, aliases: ["清迈", "chiang mai", "chiangmai", "cnx"] },
  { name: "普吉岛", country: "Thailand", lat: 7.8804, lon: 98.3923, aliases: ["普吉岛", "普吉", "phuket", "hkt"] },
  { name: "吉隆坡", country: "Malaysia", lat: 3.139, lon: 101.6869, aliases: ["吉隆坡", "kuala lumpur", "kl", "kul"] },
  { name: "巴厘岛", country: "Indonesia", lat: -8.3405, lon: 115.092, aliases: ["巴厘岛", "bali", "dps"] },
  { name: "雅加达", country: "Indonesia", lat: -6.2088, lon: 106.8456, aliases: ["雅加达", "jakarta", "jkt", "cgk"] },
  { name: "马尼拉", country: "Philippines", lat: 14.5995, lon: 120.9842, aliases: ["马尼拉", "manila", "mnl"] },
  { name: "胡志明市", country: "Vietnam", lat: 10.8231, lon: 106.6297, aliases: ["胡志明市", "胡志明", "ho chi minh", "hcmc", "sgn"] },
  { name: "河内", country: "Vietnam", lat: 21.0285, lon: 105.8542, aliases: ["河内", "hanoi", "han"] },
  { name: "悉尼", country: "Australia", lat: -33.8688, lon: 151.2093, aliases: ["悉尼", "sydney", "syd"] },
  { name: "墨尔本", country: "Australia", lat: -37.8136, lon: 144.9631, aliases: ["墨尔本", "melbourne", "mel"] },
  { name: "奥克兰", country: "New Zealand", lat: -36.8485, lon: 174.7633, aliases: ["奥克兰", "auckland", "akl"] },
  { name: "孟买", country: "India", lat: 19.076, lon: 72.8777, aliases: ["孟买", "mumbai", "bom"] },
  { name: "新德里", country: "India", lat: 28.6139, lon: 77.209, aliases: ["新德里", "德里", "delhi", "new delhi", "del"] },
  { name: "班加罗尔", country: "India", lat: 12.9716, lon: 77.5946, aliases: ["班加罗尔", "bengaluru", "bangalore", "blr"] },
  { name: "迪拜", country: "UAE", lat: 25.2048, lon: 55.2708, aliases: ["迪拜", "dubai", "dxb"] },

  // Europe
  { name: "伦敦", country: "UK", lat: 51.5072, lon: -0.1276, aliases: ["伦敦", "london", "ldn", "lon", "lhr"] },
  { name: "巴黎", country: "France", lat: 48.8566, lon: 2.3522, aliases: ["巴黎", "paris", "par", "cdg"] },
  { name: "柏林", country: "Germany", lat: 52.52, lon: 13.405, aliases: ["柏林", "berlin", "ber"] },
  { name: "慕尼黑", country: "Germany", lat: 48.1351, lon: 11.582, aliases: ["慕尼黑", "munich", "muc"] },
  { name: "法兰克福", country: "Germany", lat: 50.1109, lon: 8.6821, aliases: ["法兰克福", "frankfurt", "fra"] },
  { name: "阿姆斯特丹", country: "Netherlands", lat: 52.3676, lon: 4.9041, aliases: ["阿姆斯特丹", "amsterdam", "ams"] },
  { name: "苏黎世", country: "Switzerland", lat: 47.3769, lon: 8.5417, aliases: ["苏黎世", "zurich", "zrh"] },
  { name: "日内瓦", country: "Switzerland", lat: 46.2044, lon: 6.1432, aliases: ["日内瓦", "geneva", "gva"] },
  { name: "马德里", country: "Spain", lat: 40.4168, lon: -3.7038, aliases: ["马德里", "madrid", "mad"] },
  { name: "巴塞罗那", country: "Spain", lat: 41.3874, lon: 2.1686, aliases: ["巴塞罗那", "barcelona", "bcn"] },
  { name: "罗马", country: "Italy", lat: 41.9028, lon: 12.4964, aliases: ["罗马", "rome", "rom", "fco"] },
  { name: "米兰", country: "Italy", lat: 45.4642, lon: 9.19, aliases: ["米兰", "milan", "mil", "mxp"] },
  { name: "维也纳", country: "Austria", lat: 48.2082, lon: 16.3738, aliases: ["维也纳", "vienna", "vie"] },
  { name: "斯德哥尔摩", country: "Sweden", lat: 59.3293, lon: 18.0686, aliases: ["斯德哥尔摩", "stockholm", "arn"] },
  { name: "莫斯科", country: "Russia", lat: 55.7558, lon: 37.6173, aliases: ["莫斯科", "moscow", "svo"] },
  { name: "伊斯坦布尔", country: "Turkey", lat: 41.0082, lon: 28.9784, aliases: ["伊斯坦布尔", "istanbul", "ist"] },
  { name: "都柏林", country: "Ireland", lat: 53.3498, lon: -6.2603, aliases: ["都柏林", "dublin", "dub"] },
  { name: "布拉格", country: "Czechia", lat: 50.0755, lon: 14.4378, aliases: ["布拉格", "prague", "prg"] },
  { name: "里斯本", country: "Portugal", lat: 38.7223, lon: -9.1393, aliases: ["里斯本", "lisbon", "lis"] },

  // Americas
  { name: "纽约", country: "USA", lat: 40.7128, lon: -74.006, aliases: ["纽约", "new york", "newyork", "ny", "nyc", "jfk"] },
  { name: "洛杉矶", country: "USA", lat: 34.0522, lon: -118.2437, aliases: ["洛杉矶", "los angeles", "losangeles", "la", "lax"] },
  { name: "旧金山", country: "USA", lat: 37.7749, lon: -122.4194, aliases: ["旧金山", "三藩市", "san francisco", "sanfrancisco", "sf", "sfo"] },
  { name: "西雅图", country: "USA", lat: 47.6062, lon: -122.3321, aliases: ["西雅图", "seattle", "sea"] },
  { name: "芝加哥", country: "USA", lat: 41.8781, lon: -87.6298, aliases: ["芝加哥", "chicago", "chi", "ord"] },
  { name: "波士顿", country: "USA", lat: 42.3601, lon: -71.0589, aliases: ["波士顿", "boston", "bos"] },
  { name: "华盛顿", country: "USA", lat: 38.9072, lon: -77.0369, aliases: ["华盛顿", "washington", "dc", "iad"] },
  { name: "奥斯汀", country: "USA", lat: 30.2672, lon: -97.7431, aliases: ["奥斯汀", "austin", "aus"] },
  { name: "迈阿密", country: "USA", lat: 25.7617, lon: -80.1918, aliases: ["迈阿密", "miami", "mia"] },
  { name: "圣地亚哥", country: "USA", lat: 32.7157, lon: -117.1611, aliases: ["圣地亚哥", "san diego", "sandiego", "san"] },
  { name: "多伦多", country: "Canada", lat: 43.6532, lon: -79.3832, aliases: ["多伦多", "toronto", "tor", "yyz"] },
  { name: "温哥华", country: "Canada", lat: 49.2827, lon: -123.1207, aliases: ["温哥华", "vancouver", "van", "yvr"] },
  { name: "蒙特利尔", country: "Canada", lat: 45.5017, lon: -73.5673, aliases: ["蒙特利尔", "montreal", "yul"] },
  { name: "墨西哥城", country: "Mexico", lat: 19.4326, lon: -99.1332, aliases: ["墨西哥城", "mexico city", "cdmx", "mex"] },
  { name: "圣保罗", country: "Brazil", lat: -23.5505, lon: -46.6333, aliases: ["圣保罗", "sao paulo", "gru"] },
];

function normalizePlaceKey(value: string): string {
  return value.trim().toLowerCase().replace(/[\s'’.-]+/g, "");
}

const PLACE_INDEX = new Map<string, SpotlightPlace>();
for (const entry of BUILTIN_PLACES) {
  const place: SpotlightPlace = {
    name: entry.name,
    displayName: [entry.name, entry.admin1, entry.country]
      .filter(Boolean)
      .join(", "),
    country: entry.country,
    admin1: entry.admin1,
    latitude: entry.lat,
    longitude: entry.lon,
  };
  for (const alias of entry.aliases) {
    PLACE_INDEX.set(normalizePlaceKey(alias), place);
  }
}

const RESERVED_KEYWORDS = new Set([
  "calendar",
  "cal",
  "schedule",
  "today",
  "tomorrow",
  "yesterday",
  "thisweek",
  "nextweek",
  "thismonth",
  "nextmonth",
  "week",
  "month",
  "todo",
  "task",
  "tasks",
  "meeting",
  "file",
  "image",
  "gallery",
  "flowchart",
  "mindmap",
  "mermaid",
  "vscode",
  "iterm",
  "iterm2",
  "canvas",
  "agent",
  "weather",
  "calc",
  "calculator",
  "日历",
  "日程",
  "今天",
  "今日",
  "明天",
  "明日",
  "昨天",
  "本周",
  "这周",
  "下周",
  "本月",
  "这个月",
  "下月",
  "下个月",
  "任务",
  "待办",
  "会议",
  "会议纪要",
  "图片",
  "图集",
  "流程图",
  "思维导图",
  "计算器",
  "天气",
  "命令执行",
  "本地应用",
  "子画布",
]);

function extractWeatherTrigger(
  rawQuery: string,
  forceExplicit = false,
): { placeQuery: string; explicit: boolean } | null {
  const trimmed = rawQuery.trim();
  if (!trimmed) return null;

  const prefixZh = trimmed.match(/^天气[\s:：]+(.+)$/);
  if (prefixZh) return { placeQuery: prefixZh[1].trim(), explicit: true };

  const suffixZh = trimmed.match(/^(.+?)\s*天气$/);
  if (suffixZh && suffixZh[1].trim()) {
    return { placeQuery: suffixZh[1].trim(), explicit: true };
  }

  const prefixEn = trimmed.match(/^weather(?:\s+(?:in|at|for))?\s+(.+)$/i);
  if (prefixEn) return { placeQuery: prefixEn[1].trim(), explicit: true };

  const suffixEn = trimmed.match(/^(.+?)\s+weather$/i);
  if (suffixEn && suffixEn[1].trim()) {
    return { placeQuery: suffixEn[1].trim(), explicit: true };
  }

  return { placeQuery: trimmed, explicit: forceExplicit };
}

export function matchBuiltinPlace(
  rawQuery: string,
  options?: { forceExplicit?: boolean },
): { place: SpotlightPlace; explicit: boolean } | null {
  const extracted = extractWeatherTrigger(
    rawQuery,
    Boolean(options?.forceExplicit),
  );
  if (!extracted || !extracted.placeQuery) return null;

  if (!extracted.explicit) {
    if (evaluateSpotlightCalc(rawQuery) || parseConversionQuery(rawQuery)) {
      return null;
    }
    const key = normalizePlaceKey(extracted.placeQuery);
    if (!key || RESERVED_KEYWORDS.has(key) || isKnownUnitToken(extracted.placeQuery)) {
      return null;
    }
  }

  const normalized = normalizePlaceKey(extracted.placeQuery);
  const hit = PLACE_INDEX.get(normalized);
  if (hit) return { place: hit, explicit: extracted.explicit };
  return null;
}

const CLEAN_PLACE_RE = /^(?:[\u4e00-\u9fff]{2,16}|[a-zA-Z][a-zA-Z\s'’-]{1,28})$/;

export function shouldGeocodePlace(
  rawQuery: string,
  options?: { forceExplicit?: boolean },
): { placeQuery: string; explicit: boolean } | null {
  const forceExplicit = Boolean(options?.forceExplicit);
  const extracted = extractWeatherTrigger(rawQuery, forceExplicit);
  if (!extracted || !extracted.placeQuery) return null;
  if (matchBuiltinPlace(rawQuery, options)) return null;

  if (extracted.explicit) {
    return extracted.placeQuery.length >= 2 ? extracted : null;
  }

  if (evaluateSpotlightCalc(rawQuery) || parseConversionQuery(rawQuery)) {
    return null;
  }
  const normalized = normalizePlaceKey(extracted.placeQuery);
  if (
    !normalized ||
    RESERVED_KEYWORDS.has(normalized) ||
    isKnownUnitToken(extracted.placeQuery)
  ) {
    return null;
  }
  if (!CLEAN_PLACE_RE.test(extracted.placeQuery)) return null;

  // Avoid firing geocoding for multi-word English phrases with > 3 words
  if (/^[a-zA-Z\s'’-]+$/.test(extracted.placeQuery)) {
    const words = extracted.placeQuery.trim().split(/\s+/);
    if (words.length > 3 || extracted.placeQuery.trim().length < 3) return null;
  }
  return extracted;
}

type GeocodeCandidate = {
  name?: string;
  country?: string;
  admin1?: string;
  latitude?: number;
  longitude?: number;
  feature_code?: string;
  population?: number;
};

export async function geocodeSpotlightPlace(
  placeQuery: string,
  language: string,
  explicit: boolean,
  signal: AbortSignal,
): Promise<SpotlightPlace | null> {
  const q = placeQuery.trim();
  if (!q) return null;
  const cacheKey = `geo:${language}:${normalizePlaceKey(q)}`;
  const cached = readToolCache<SpotlightPlace | { none: true }>(cacheKey);
  if (cached && Date.now() - cached.saved < 86400000) {
    return "none" in cached.data ? null : cached.data;
  }

  const data = await toolJson(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=5&language=${encodeURIComponent(language)}&format=json`,
    signal,
  );
  if (signal.aborted) return null;

  const list: GeocodeCandidate[] = Array.isArray(data?.results)
    ? data.results
    : [];
  const valid = list.filter(
    (item) =>
      typeof item.name === "string" &&
      Number.isFinite(item.latitude) &&
      Math.abs(item.latitude!) <= 90 &&
      Number.isFinite(item.longitude) &&
      Math.abs(item.longitude!) <= 180,
  );

  const normQ = normalizePlaceKey(q);
  let chosen: GeocodeCandidate | undefined;
  if (explicit) {
    chosen = valid[0];
  } else {
    chosen = valid.find((item) => {
      const normName = normalizePlaceKey(item.name || "");
      const isPopulated = !item.feature_code || item.feature_code.startsWith("PPL");
      const hasPop = (item.population || 0) >= 50000;
      return normName === normQ && isPopulated && hasPop;
    });
  }

  if (!chosen) {
    saveToolCache(cacheKey, { none: true });
    return null;
  }

  const place: SpotlightPlace = {
    name: chosen.name!,
    displayName: [chosen.name, chosen.admin1, chosen.country]
      .filter(Boolean)
      .join(", "),
    country: chosen.country,
    admin1: chosen.admin1,
    latitude: chosen.latitude!,
    longitude: chosen.longitude!,
  };
  saveToolCache(cacheKey, place);
  return place;
}
