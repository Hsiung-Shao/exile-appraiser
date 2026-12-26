import { ParsedItem } from "@/parser";
// exile-appraiser: 交易層 request 函式改帶 TradeContext(activeTradeContext(),shell 注入);accountName 在 ctx 裡
import { activeTradeContext, tradeSession } from "./common";
// exile-appraiser: 2026-12-26 符合超過 1 萬筆 → 自動加價格上限再查,找出真正最便宜的
import { setProperty } from "dot-prop";
import {
  canSearchNow,
  findCheapest,
  firstCap,
  type CapState,
} from "@exile-appraiser/core/price/cheapest";
import { usePoeninja } from "@/web/background/Prices";
import { shallowRef, computed, shallowReactive } from "vue";
import { ItemFilters, StatFilter } from "../filters/interfaces";
import {
  SearchResult,
  PricingResult,
  createTradeRequest,
  requestTradeResultList,
  requestResults,
} from "@/web/price-check/trade/pathofexile-trade";

const API_FETCH_LIMIT = 100;
const MIN_NOT_GROUPED = 7;
const MIN_GROUPED = 10;

// exile-appraiser: 2026-12-15 只看 D/C、D/E、E/C 標價(`keeps`):分組前先濾掉,補抓頁數照濾過的數量算;
// 切換時 `refill()` 從停下的地方接著抓(上限同原本 API_FETCH_LIMIT)。查詢組法不動
export function useTradeApi(keeps: (currency: string) => boolean = () => true) {
  let searchId = 0;
  let more: (() => Promise<void>) | null = null;
  let fetching = 0;
  const error = shallowRef<string | null>(null);
  const searchResult = shallowRef<SearchResult | null>(null);
  const fetchResults = shallowRef<PricingResult[]>([]);
  const capState = shallowRef<CapState | null>(null);

  const groupedResults = computed(() => {
    const out: Array<PricingResult & { listedTimes: number }> = [];
    for (const result of fetchResults.value) {
      if (result == null) break;
      if (!keeps(result.priceCurrency)) continue;
      if (out.length === 0) {
        out.push({ listedTimes: 1, ...result });
        continue;
      }
      const existingRes = out.find(
        (added, idx) =>
          (added.accountName === result.accountName &&
            added.priceCurrency === result.priceCurrency &&
            added.priceAmount === result.priceAmount) ||
          (added.accountName === result.accountName && out.length - idx <= 2), // last or prev
      );
      if (existingRes) {
        if (existingRes.stackSize) {
          existingRes.stackSize += result.stackSize!;
        } else {
          existingRes.listedTimes += 1;
        }
      } else {
        out.push({ listedTimes: 1, ...result });
      }
    }
    return out;
  });

  async function search(
    filters: ItemFilters,
    stats: StatFilter[],
    item: ParsedItem,
  ) {
    let request: ReturnType<typeof createTradeRequest> | undefined;
    // exile-appraiser: 移到 try 外,舊的一次失敗時 catch 才比得出來
    searchId += 1;
    const _searchId = searchId;
    try {
      more = null;
      error.value = null;
      searchResult.value = null;
      capState.value = null;
      const _fetchResults: PricingResult[] = shallowReactive([]);
      fetchResults.value = _fetchResults;

      request = createTradeRequest(filters, stats, item);
      let _searchResult = await requestTradeResultList(
        activeTradeContext(),
        request,
        filters.trade.league,
      );
      if (_searchId !== searchId) {
        return;
      }
      searchResult.value = _searchResult;
      if (_searchResult.inexact && _searchResult.result.length) {
        const ctx = activeTradeContext();
        const cap = firstCap(
          await requestResults(
            ctx,
            _searchResult.id,
            _searchResult.result.slice(0, 10),
          ),
          "poe2",
          filters.trade.currency,
          usePoeninja().xchgRate.value,
        );
        if (_searchId !== searchId) return;
        const found =
          cap == null
            ? { result: _searchResult, state: "unsure" as const }
            : await findCheapest(_searchResult, {
                cap,
                canSearch: () =>
                  _searchId === searchId &&
                  canSearchNow(tradeSession(ctx.realm).limits.SEARCH),
                search: (max) => {
                  const capped = createTradeRequest(filters, stats, item);
                  setProperty(
                    capped.query.filters,
                    "trade_filters.filters.price.max",
                    max,
                  );
                  return requestTradeResultList(
                    ctx,
                    capped,
                    filters.trade.league,
                  );
                },
                log: (line) => {
                  console.log(line);
                },
              });
        if (_searchId !== searchId) return;
        _searchResult = found.result;
        searchResult.value = _searchResult;
        capState.value = found.state;
      }

      // first two req are parallel, then sequential on demand
      {
        const r1 =
          _searchResult.result.length > 0
            ? requestResults(
                activeTradeContext(),
                _searchResult.id,
                _searchResult.result.slice(0, 10),
              ).then((results) => {
                _fetchResults.push(...results);
              })
            : Promise.resolve();
        const r2 =
          _searchResult.result.length > 10
            ? requestResults(
                activeTradeContext(),
                _searchResult.id,
                _searchResult.result.slice(10, 20),
              ).then(async (results) => {
                await r1.then(() => {
                  _fetchResults.push(...results);
                });
              })
            : Promise.resolve();
        await Promise.all([r1, r2]);
      }

      let fetched = 20;
      async function fetchMore(): Promise<void> {
        if (_searchId !== searchId) return;
        const totalGrouped = groupedResults.value.length;
        const totalNotGrouped = groupedResults.value.reduce(
          (len, res) => (res.listedTimes <= 2 ? len + 1 : len),
          0,
        );
        if (
          (totalNotGrouped < MIN_NOT_GROUPED || totalGrouped < MIN_GROUPED) &&
          fetched < _searchResult.result.length &&
          fetched < API_FETCH_LIMIT
        ) {
          await requestResults(
            activeTradeContext(),
            _searchResult.id,
            _searchResult.result.slice(fetched, fetched + 10),
          ).then((results) => {
            _fetchResults.push(...results);
          });
          fetched += 10;
          await fetchMore();
        }
      }
      more = fetchMore;
      await runMore();
    } catch (err) {
      // exile-appraiser: 已經開始另一次查詢(「不看詞綴再查」)→ 舊的失敗不能蓋掉新結果
      if (_searchId !== searchId) return;
      error.value = (err as Error).message;
      // exile-appraiser: GitHub issue #97 —— 物件在記錄裡只剩 [object Object],堆疊另印一行
      console.error(`[trade] 查價失敗:${(err as Error)?.stack ?? String(err)}`);
      // Dump everything needed to reproduce the failure offline: the item
      // text as copied from the game, the request body that was (or could
      // not be) built, and the error. Visible in DevTools; the zh-TW fork
      // relies on this to turn a report into a fixture quickly.
      console.error("[trade] search failed", {
        error: err,
        league: filters?.trade?.league,
        request: request
          ? JSON.stringify(request)
          : "(createTradeRequest threw)",
        item: item?.rawText,
      });
    }
  }

  /** 同一次搜尋只跑一個補抓迴圈(迴圈每輪都重看條件,切換過濾時正在跑的那個會接手) */
  async function runMore() {
    const id = searchId;
    if (!more || fetching === id) return;
    fetching = id; // 上一次搜尋的迴圈還沒結束也不擋這一次
    try {
      await more();
    } finally {
      if (fetching === id) fetching = 0;
    }
  }

  return {
    error,
    searchResult,
    capState,
    groupedResults,
    search,
    /** 已抓回的掛單數 / 其中標價通貨符合的筆數(過濾說明用) */
    scanned: computed(() => fetchResults.value.length),
    kept: computed(
      () =>
        fetchResults.value.filter((r) => r != null && keeps(r.priceCurrency))
          .length,
    ),
    refill() {
      const id = searchId;
      runMore().catch((err) => {
        if (id !== searchId) return;
        error.value = (err as Error).message;
        console.error(`[trade] 查價失敗:${(err as Error)?.stack ?? String(err)}`);
      });
    },
  };
}
