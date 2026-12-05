import { FullContentExportContext } from "./ExportPreviewContext";
import { memo, useContext, useEffect, useRef, useState } from "react";
import {
  Calculator,
  ArrowLeftRight,
  Thermometer,
  Ruler,
  CloudSun,
  CalendarDays,
  RotateCw,
  Delete,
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
  CONVERSION_MODES,
  CONVERSION_MODE_NAMES,
  CONVERSION_DEFAULTS,
  calculate,
  tryCalculate,
  convertValue,
  conversionUnits,
  effectiveConversionMode,
  isCalculatorToolKind,
  numberText,
  toolState,
  type ConversionMode,
  type ActiveConversionMode,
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
  const conversion = effectiveConversionMode(kind, value);
  const rememberedUnits = useRef<
    Partial<Record<ActiveConversionMode, { from: string; to: string }>>
  >({});
  const activeMode = conversion === "none" ? undefined : conversion;
  const units = conversionUnits(conversion);
  const defaults = activeMode ? CONVERSION_DEFAULTS[activeMode] : undefined;
  const from =
    activeMode && value.from && units.includes(value.from)
      ? value.from
      : (defaults?.from ?? "");
  const to =
    activeMode && value.to && units.includes(value.to)
      ? value.to
      : (defaults?.to ?? "");

  const [rates, setRates] = useState<Rates>(),
    [rateError, setRateError] = useState(""),
    [loading, setLoading] = useState(false),
    [stale, setStale] = useState(false),
    [revision, refresh] = useState(0);

  useEffect(() => {
    if (conversion !== "currency") {
      setLoading(false);
      setRateError("");
      return;
    }
    const controller = new AbortController(),
      key = "rates:" + from,
      stored = readToolCache<Rates>(key),
      cached = validRates(stored?.data, from) ? stored : undefined;
    setRates(cached?.data);
    setRateError("");
    setStale(!!cached);
    if (!revision && cached && Date.now() - cached.saved < 3600000) {
      setStale(false);
      return;
    }
    setLoading(true);
    toolJson(
      `https://api.frankfurter.dev/v1/latest?base=${encodeURIComponent(from)}`,
      controller.signal,
    )
      .then((data) => {
        if (!validRates(data, from)) throw Error("汇率数据无效");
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
  }, [conversion, from, revision]);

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
  const changeConversion = (nextMode: ConversionMode) => {
    if (conversion !== "none") {
      rememberedUnits.current[conversion] = { from, to };
    }
    if (nextMode === "none") {
      change({ conversion: "none", from: undefined, to: undefined });
      return;
    }
    const nextUnits =
      rememberedUnits.current[nextMode] ?? CONVERSION_DEFAULTS[nextMode];
    change({
      conversion: nextMode,
      from: nextUnits.from,
      to: nextUnits.to,
    });
  };

  const evaluated = tryCalculate(expression);
  const evaluatedText = Number.isFinite(evaluated) ? numberText(evaluated) : "";
  const showSourcePreview =
    !!evaluatedText && expression.trim() !== evaluatedText;
  const rate =
    conversion === "currency"
      ? from === to
        ? 1
        : rates?.base === from
          ? rates.rates[to]
          : undefined
      : undefined;
  const converted =
    conversion === "none"
      ? NaN
      : convertValue(conversion, evaluated, from, to, rate);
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
      {conversion !== "none" && (
        <div className="calculator-conversion-bar">
          <span className="calculator-conversion-source">
            {showSourcePreview
              ? `= ${evaluatedText} ${unitSymbol(from)} →`
              : `${unitSymbol(from)} →`}
          </span>
          <output
            className="calculator-conversion-result"
            aria-label={tr("转换结果")}
          >
            {numberText(converted)}{" "}
            <small>{unitSymbol(to)}</small>
          </output>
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
        className="calculator-conversion-panel"
        data-active={conversion !== "none"}
      >
        <div className="calculator-conversion-mode">
          <span className="calculator-conversion-label" aria-hidden="true">
            {tr("转换方式")}
          </span>
          <SelectField
            ariaLabel={tr("转换方式")}
            compact
            placement="portal"
            value={conversion}
            options={CONVERSION_MODES.map((m) => ({
              value: m,
              label: tr(CONVERSION_MODE_NAMES[m]),
            }))}
            onChange={(next) => changeConversion(next as ConversionMode)}
          />
        </div>
        {conversion !== "none" && (
          <div className="conversion-units">
            <SelectField
              ariaLabel={tr("原始单位")}
              compact
              placement="portal"
              value={from}
              options={units.map((unit) => ({
                value: unit,
                label: unitLabel(unit),
                shortLabel: unitSymbol(unit),
              }))}
              onChange={(nextFrom) => change({ from: nextFrom })}
            />
            <button
              type="button"
              className="conversion-swap"
              title={tr("交换单位")}
              aria-label={tr("交换单位")}
              onClick={() => change({ from: to, to: from })}
            >
              <ArrowLeftRight size={17} />
            </button>
            <SelectField
              ariaLabel={tr("目标单位")}
              compact
              placement="portal"
              value={to}
              options={units.map((unit) => ({
                value: unit,
                label: unitLabel(unit),
                shortLabel: unitSymbol(unit),
              }))}
              onChange={(nextTo) => change({ to: nextTo })}
            />
          </div>
        )}
        {conversion === "currency" && (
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
      </div>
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
  const conversion = isCalculator
    ? effectiveConversionMode(kind, value)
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
        data-conversion={conversion}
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
