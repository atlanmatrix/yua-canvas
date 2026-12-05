import { FullContentExportContext } from "./ExportPreviewContext";
import {
  memo,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import {
  Calculator,
  ArrowLeftRight,
  Thermometer,
  Ruler,
  CloudSun,
  CalendarDays,
  RotateCw,
  Delete,
  ChevronDown,
  CircleAlert,
  X,
} from "./icons";
import { GameCard, GAME_ICONS } from "./GameCard";
import { isGameKind, type GameKind } from "./relaxGames";
import { ScheduleCard } from "./ScheduleCard";
import { SelectField } from "./SelectField";
import { WeatherTool } from "./WeatherTool";
import type { Card } from "./storage";
import { PreviewBoundary } from "./PreviewBoundary";
import {
  TOOL_NAMES,
  ACTIVE_CONVERSION_MODES,
  CONVERSION_MODE_NAMES,
  CONVERSION_SHORT_NAMES,
  calculate,
  tryCalculate,
  convertValue,
  conversionUnits,
  activeConversionModes,
  conversionPair,
  isCalculatorToolKind,
  numberText,
  toolState,
  type ActiveConversionMode,
  type ConversionUnitPair,
  type ToolKind,
  type ToolState,
} from "./tools";
import { readToolCache, saveToolCache, toolJson } from "./toolData";
import { t as tr, usePreferences } from "./i18n";
export const TOOL_ICONS = {
  ...GAME_ICONS,
  calculator: Calculator,
  currency: ArrowLeftRight,
  temperature: Thermometer,
  distance: Ruler,
  weather: CloudSun,
  calendar: CalendarDays,
};
const CONVERSION_ICONS: Record<ActiveConversionMode, typeof Ruler> = {
  distance: Ruler,
  temperature: Thermometer,
  currency: ArrowLeftRight,
};
type Change = (next: Partial<ToolState>) => void;
const unitNames: Record<string, string> = {
  mm: "毫米",
  cm: "厘米",
  m: "米",
  km: "千米",
  in: "英寸",
  ft: "英尺",
  yd: "码",
  mi: "英里",
  nmi: "海里",
  C: "摄氏度",
  F: "华氏度",
};
const basicKeyRows = [
  ["AC", "(", ")", "÷"],
  ["7", "8", "9", "×"],
  ["4", "5", "6", "−"],
  ["1", "2", "3", "+"],
  ["⌫", "0", ".", "="],
];
const scientificKeyRows = [
  ["sin", "cos"],
  ["tan", "√"],
  ["log", "ln"],
  ["x²", "xʸ"],
  ["π", "e"],
];
const scientificTokens: Record<string, string> = {
  sin: "sin(",
  cos: "cos(",
  tan: "tan(",
  "√": "sqrt(",
  log: "log(",
  ln: "ln(",
  "x²": "^2",
  xʸ: "^",
};

type Rates = { base: string; date: string; rates: Record<string, number> };
function validRates(data: any, base: string): data is Rates {
  return (
    !!data &&
    data.base === base &&
    /^\d{4}-\d{2}-\d{2}$/.test(data.date) &&
    !!data.rates &&
    typeof data.rates === "object" &&
    !Array.isArray(data.rates) &&
    Object.values(data.rates).every(
      (v) => typeof v === "number" && Number.isFinite(v) && v > 0,
    )
  );
}

const unitSymbol = (unit: string) =>
  unit === "C" || unit === "F" ? "°" + unit : unit;

function CalculatorTool({
  kind,
  value,
  change,
  scientific,
}: {
  kind: string;
  value: ToolState;
  change: Change;
  scientific: boolean;
}) {
  const full = useContext(FullContentExportContext);
  const [error, setError] = useState("");
  const expression = value.expression ?? value.amount ?? "";
  const activeModes = activeConversionModes(kind, value);
  const hasCurrency = activeModes.includes("currency");
  const unitPairs: Record<ActiveConversionMode, ConversionUnitPair> = {
    distance: conversionPair(kind, value, "distance"),
    temperature: conversionPair(kind, value, "temperature"),
    currency: conversionPair(kind, value, "currency"),
  };
  const currencyFrom = unitPairs.currency.from;

  const [rates, setRates] = useState<Rates>(),
    [rateError, setRateError] = useState(""),
    [loading, setLoading] = useState(false),
    [stale, setStale] = useState(false),
    [revision, refresh] = useState(0);

  const [openMode, setOpenMode] = useState<ActiveConversionMode | null>(null);
  const rowRefs = useRef<
    Partial<Record<ActiveConversionMode, HTMLButtonElement | null>>
  >({});
  const popoverRef = useRef<HTMLDivElement>(null);
  const [popoverPos, setPopoverPos] = useState<
    { style: CSSProperties; placement: "top" | "bottom" } | undefined
  >();

  useEffect(() => {
    if (openMode && !activeModes.includes(openMode)) {
      setOpenMode(null);
    }
  }, [openMode, activeModes]);

  useLayoutEffect(() => {
    if (!openMode) {
      setPopoverPos(undefined);
      return;
    }
    const update = () => {
      const anchor = rowRefs.current[openMode];
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const margin = 8;
      const gap = 8;
      const width = Math.min(312, vw - margin * 2);
      const desiredHeight = openMode === "currency" ? 168 : 132;
      const spaceBelow = vh - rect.bottom - margin - gap;
      const spaceAbove = rect.top - margin - gap;
      const openAbove = spaceBelow < desiredHeight && spaceAbove > spaceBelow;
      const anchorCenter = rect.left + rect.width / 2;
      const left = Math.max(
        margin,
        Math.min(anchorCenter - width / 2, vw - width - margin),
      );
      const arrowX = Math.max(16, Math.min(anchorCenter - left, width - 16));
      const style: CSSProperties & { "--arrow-x"?: string } = openAbove
        ? {
            position: "fixed",
            left,
            bottom: vh - rect.top + gap,
            width,
            maxHeight: Math.max(120, spaceAbove),
            "--arrow-x": `${arrowX}px`,
          }
        : {
            position: "fixed",
            left,
            top: rect.bottom + gap,
            width,
            maxHeight: Math.max(120, spaceBelow),
            "--arrow-x": `${arrowX}px`,
          };
      setPopoverPos({
        style,
        placement: openAbove ? "top" : "bottom",
      });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [openMode]);

  useEffect(() => {
    if (!openMode) return;
    const onOutside = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      const anchor = rowRefs.current[openMode];
      if (
        anchor?.contains(target) ||
        popoverRef.current?.contains(target) ||
        (target instanceof Element && target.closest(".app-select-floating"))
      ) {
        return;
      }
      setOpenMode(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.querySelector(".app-select-floating")) return;
      e.preventDefault();
      e.stopPropagation();
      const anchor = rowRefs.current[openMode];
      setOpenMode(null);
      anchor?.focus();
    };
    document.addEventListener("pointerdown", onOutside, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onOutside, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [openMode]);

  useEffect(() => {
    if (!hasCurrency) {
      setLoading(false);
      setRateError("");
      return;
    }
    const controller = new AbortController(),
      key = "rates:" + currencyFrom,
      stored = readToolCache<Rates>(key),
      cached = validRates(stored?.data, currencyFrom) ? stored : undefined;
    setRates(cached?.data);
    setRateError("");
    setStale(!!cached);
    if (!revision && cached && Date.now() - cached.saved < 3600000) {
      setStale(false);
      return;
    }
    setLoading(true);
    toolJson(
      `https://api.frankfurter.dev/v1/latest?base=${encodeURIComponent(currencyFrom)}`,
      controller.signal,
    )
      .then((data) => {
        if (!validRates(data, currencyFrom)) throw Error("汇率数据无效");
        if (!controller.signal.aborted) {
          saveToolCache(key, data);
          setRates(data);
          setStale(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setRateError(
            cached ? "离线缓存，数据可能已过期" : "暂时无法获取汇率，请重试",
          );
          setStale(!!cached);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [hasCurrency, currencyFrom, revision]);

  const run = () => {
    try {
      const result = numberText(calculate(expression));
      change({
        expression: result,
        amount: undefined,
        history: [`${expression} = ${result}`, ...(value.history || [])].slice(
          0,
          5,
        ),
      });
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "表达式无效");
    }
  };
  const append = (key: string) => {
    change({
      expression:
        key === "AC"
          ? ""
          : key === "⌫"
            ? expression.slice(0, -1)
            : (expression + (scientificTokens[key] ?? key)).slice(0, 2000),
      amount: undefined,
    });
    setError("");
  };
  const toggleMode = (mode: ActiveConversionMode) => {
    const enabled = activeModes.includes(mode);
    const nextModes = ACTIVE_CONVERSION_MODES.filter((m) =>
      m === mode ? !enabled : activeModes.includes(m),
    );
    const nextUnitMap: Partial<
      Record<ActiveConversionMode, ConversionUnitPair>
    > = { ...(value.conversionUnits || {}) };
    for (const m of activeModes) {
      if (!nextUnitMap[m]) nextUnitMap[m] = unitPairs[m];
    }
    if (enabled && openMode === mode) {
      setOpenMode(null);
    }
    change({
      conversions: nextModes,
      conversionUnits: Object.keys(nextUnitMap).length
        ? nextUnitMap
        : undefined,
      conversion: undefined,
      from: undefined,
      to: undefined,
    });
  };
  const updateUnits = (
    mode: ActiveConversionMode,
    patch: Partial<ConversionUnitPair>,
  ) => {
    const nextUnitMap: Partial<
      Record<ActiveConversionMode, ConversionUnitPair>
    > = { ...(value.conversionUnits || {}) };
    for (const m of activeModes) {
      if (!nextUnitMap[m]) nextUnitMap[m] = unitPairs[m];
    }
    nextUnitMap[mode] = { ...unitPairs[mode], ...patch };
    change({
      conversions: activeModes,
      conversionUnits: nextUnitMap,
      conversion: undefined,
      from: undefined,
      to: undefined,
    });
  };

  const evaluated = tryCalculate(expression);
  const evaluatedText = Number.isFinite(evaluated) ? numberText(evaluated) : "";
  const showSourcePreview =
    !!evaluatedText && expression.trim() !== evaluatedText;
  const currencyPair = unitPairs.currency;
  const rate =
    currencyPair.from === currencyPair.to
      ? 1
      : rates?.base === currencyPair.from
        ? rates.rates[currencyPair.to]
        : undefined;
  const unitLabel = (unit: string) =>
    unitNames[unit]
      ? `${tr(unitNames[unit])} (${unitSymbol(unit)})`
      : unit;

  return (
    <>
      <input
        className="calculator-display"
        aria-label={tr("计算表达式")}
        value={expression}
        placeholder="0"
        maxLength={2000}
        spellCheck={false}
        onChange={(e) => {
          change({ expression: e.target.value, amount: undefined });
          setError("");
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          if (e.key === "Enter") {
            e.preventDefault();
            run();
          }
        }}
      />
      {activeModes.length > 0 && (
        <div className="calculator-conversion-list">
          {activeModes.map((mode) => {
            const pair = unitPairs[mode];
            const ModeIcon = CONVERSION_ICONS[mode];
            const converted = convertValue(
              mode,
              evaluated,
              pair.from,
              pair.to,
              mode === "currency" ? rate : undefined,
            );
            return (
              <button
                key={mode}
                ref={(el) => {
                  rowRefs.current[mode] = el;
                }}
                type="button"
                className="calculator-conversion-bar"
                data-conversion-mode={mode}
                aria-haspopup="dialog"
                aria-expanded={openMode === mode}
                aria-label={`${tr(CONVERSION_SHORT_NAMES[mode])} · ${tr("调整转换单位")}`}
                title={tr("调整转换单位")}
                onClick={() =>
                  setOpenMode((cur) => (cur === mode ? null : mode))
                }
              >
                <ModeIcon size={12} className="calculator-conversion-icon" />
                <span className="calculator-conversion-source">
                  {showSourcePreview
                    ? `= ${evaluatedText} ${unitSymbol(pair.from)} →`
                    : `${unitSymbol(pair.from)} →`}
                </span>
                <output
                  className="calculator-conversion-result"
                  aria-label={tr("转换结果")}
                >
                  {numberText(converted)} <small>{unitSymbol(pair.to)}</small>
                </output>
                {mode === "currency" && rateError && (
                  <span
                    className="calculator-conversion-warn"
                    title={tr(rateError)}
                    aria-label={tr(rateError)}
                  >
                    <CircleAlert size={12} />
                  </span>
                )}
                <ChevronDown size={12} className="calculator-conversion-caret" />
              </button>
            );
          })}
        </div>
      )}
      {error && (
        <p role="alert" className="tool-error">
          {tr(error)}
        </p>
      )}
      <div
        className={
          scientific ? "calculator-keys scientific-keys" : "calculator-keys"
        }
      >
        {basicKeyRows
          .flatMap((row, i) =>
            scientific ? [...scientificKeyRows[i], ...row] : row,
          )
          .map((key) => (
            <button
              key={key}
              className={key === "=" ? "primary" : ""}
              aria-label={
                key === "⌫" ? tr("退格") : key === "AC" ? tr("清空") : key
              }
              onClick={() => (key === "=" ? run() : append(key))}
            >
              {key === "⌫" ? <Delete size={16} /> : key}
            </button>
          ))}
      </div>
      <div className="calculator-history" aria-label={tr("计算历史")}>
        {(full ? value.history : value.history?.slice(0, 3))?.map(
          (entry, i) => (
            <div key={i}>{entry}</div>
          ),
        )}
      </div>
      <div
        className="calculator-conversion-dock"
        role="group"
        aria-label={tr("转换方式")}
      >
        {ACTIVE_CONVERSION_MODES.map((mode) => {
          const ModeIcon = CONVERSION_ICONS[mode];
          const selected = activeModes.includes(mode);
          return (
            <button
              key={mode}
              type="button"
              className="calculator-conversion-toggle"
              data-conversion-toggle={mode}
              aria-pressed={selected}
              title={tr(CONVERSION_MODE_NAMES[mode])}
              onClick={() => toggleMode(mode)}
            >
              <ModeIcon size={13} />
              <span>{tr(CONVERSION_SHORT_NAMES[mode])}</span>
            </button>
          );
        })}
      </div>
      {openMode &&
        popoverPos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={tr(CONVERSION_MODE_NAMES[openMode])}
            className="calculator-unit-popover"
            data-placement={popoverPos.placement}
            style={popoverPos.style}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") {
                e.preventDefault();
                const anchor = rowRefs.current[openMode];
                setOpenMode(null);
                anchor?.focus();
              }
            }}
            onWheel={(e) => {
              if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
            }}
          >
            <span className="calculator-unit-popover-arrow" aria-hidden="true" />
            <div className="calculator-unit-popover-head">
              {(() => {
                const HeadIcon = CONVERSION_ICONS[openMode];
                return <HeadIcon size={14} />;
              })()}
              <strong>{tr(CONVERSION_MODE_NAMES[openMode])}</strong>
              <button
                type="button"
                className="calculator-unit-popover-close"
                aria-label={tr("关闭单位设置")}
                onClick={() => {
                  const anchor = rowRefs.current[openMode];
                  setOpenMode(null);
                  anchor?.focus();
                }}
              >
                <X size={14} />
              </button>
            </div>
            <div className="conversion-units">
              <SelectField
                label={tr("从")}
                ariaLabel={tr("原始单位")}
                compact
                placement="portal"
                value={unitPairs[openMode].from}
                options={[...conversionUnits(openMode)].map((unit) => ({
                  value: unit,
                  label: unitLabel(unit),
                  shortLabel: unitSymbol(unit),
                }))}
                onChange={(nextFrom) =>
                  updateUnits(openMode, { from: nextFrom })
                }
              />
              <button
                type="button"
                className="conversion-swap"
                title={tr("交换单位")}
                aria-label={tr("交换单位")}
                onClick={() =>
                  updateUnits(openMode, {
                    from: unitPairs[openMode].to,
                    to: unitPairs[openMode].from,
                  })
                }
              >
                <ArrowLeftRight size={17} />
              </button>
              <SelectField
                label={tr("到")}
                ariaLabel={tr("目标单位")}
                compact
                placement="portal"
                value={unitPairs[openMode].to}
                options={[...conversionUnits(openMode)].map((unit) => ({
                  value: unit,
                  label: unitLabel(unit),
                  shortLabel: unitSymbol(unit),
                }))}
                onChange={(nextTo) => updateUnits(openMode, { to: nextTo })}
              />
            </div>
            {openMode === "currency" && (
              <div className="tool-data-status">
                <span>
                  {loading
                    ? tr("正在更新…")
                    : rateError
                      ? tr(rateError)
                      : rates
                        ? tr("汇率日期：{0}", rates.date)
                        : ""}
                  {stale && !rateError ? tr("（缓存）") : ""}
                </span>
                <button
                  type="button"
                  aria-label={tr("刷新汇率")}
                  disabled={loading}
                  onClick={() => refresh((n) => n + 1)}
                >
                  <RotateCw size={14} motionBusy={loading} />
                </button>
                <a
                  href="https://frankfurter.dev"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Frankfurter / ECB
                </a>
              </div>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

const Content = memo(function ToolContent({
  card,
  onChange,
}: {
  card: Card;
  onChange?: (text: string) => void;
}) {
  usePreferences();
  const [value, setValue] = useState(() => toolState(card.text)),
    latest = useRef(value),
    lastCardText = useRef(card.text);
  useEffect(() => {
    if (card.text === lastCardText.current) return;
    lastCardText.current = card.text;
    const next = toolState(card.text);
    if (JSON.stringify(next) === JSON.stringify(latest.current)) return;
    latest.current = next;
    setValue(next);
  }, [card.text]);
  const change: Change = (next) => {
    const updated = Object.fromEntries(
      Object.entries({ ...latest.current, ...next }).filter(
        ([, v]) => v !== undefined,
      ),
    ) as ToolState;
    latest.current = updated;
    setValue(updated);
    onChange?.(JSON.stringify(updated));
  };
  const kind = card.kind as Exclude<ToolKind, GameKind>;
  const isCalculator = isCalculatorToolKind(kind);
  const activeCount = isCalculator
    ? activeConversionModes(kind, value).length
    : undefined;
  const Icon = isCalculator ? Calculator : TOOL_ICONS[kind];
  const large =
    card.displayMode === "large" ||
    (card.displayMode === "custom" && card.customSize?.base === "large");
  const scientific = isCalculator && large;
  const title = tr(
    scientific ? "科学计算器" : isCalculator ? "计算器" : TOOL_NAMES[kind],
  );
  return (
    <section
      className={`tool-component ${isCalculator ? "tool-calculator" : `tool-${kind}`}`}
      aria-label={title}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <header className="tool-heading">
        <Icon size={17} />
        <strong>{title}</strong>
        {scientific && (
          <span className="calculator-angle" title={tr("弧度")}>
            RAD
          </span>
        )}
      </header>
      <div
        className="tool-body"
        data-conversion-count={activeCount}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        onWheel={(e) => {
          if (
            !e.ctrlKey &&
            !e.metaKey &&
            e.currentTarget.scrollHeight > e.currentTarget.clientHeight
          )
            e.stopPropagation();
        }}
      >
        {isCalculator ? (
          <CalculatorTool
            kind={kind}
            value={value}
            change={change}
            scientific={scientific}
          />
        ) : (
          <WeatherTool value={value} change={change} showDaily={large} />
        )}
      </div>
    </section>
  );
});
export function ToolCard(props: {
  card: Card;
  onChange?: (text: string) => void;
}) {
  return (
    <PreviewBoundary allowTiny>
      {isGameKind(props.card.kind) ? (
        <GameCard kind={props.card.kind} text={props.card.text} onChange={props.onChange} />
      ) : props.card.kind === "calendar" ? (
        <ScheduleCard card={props.card} onChange={props.onChange} />
      ) : <Content {...props} />}
    </PreviewBoundary>
  );
}
