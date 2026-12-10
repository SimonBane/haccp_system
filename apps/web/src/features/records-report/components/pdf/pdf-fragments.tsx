import { Circle, Path, Svg, Text, View } from "@react-pdf/renderer";
import type { ComponentProps, ReactNode } from "react";
import type { CardLayout } from "../../lib/pdf/cards";
import type {
  LaidCard,
  LaidCell,
  LaidNote,
  LaidRow,
  LaidSection,
  LaidSub,
  LeadSegment,
  TableLayout,
} from "../../lib/pdf/fit";
import { FRAME, HEADING, NOTE, type Metrics } from "../../lib/pdf/geometry";
import type { JournalPdfLabels } from "../../lib/pdf/labels";
import { showsLead } from "../../lib/pdf/paginate";
import type { CellTone } from "../../lib/pdf/table";
import { PDF_COLORS as C } from "./pdf-theme";

type Style = Exclude<
  NonNullable<ComponentProps<typeof View>["style"]>,
  readonly unknown[]
>;

// Every line is a fixed-height box we broke ourselves; react-pdf must never re-wrap it.
const TEXT_LINE_HEIGHT = 1.36;
// Noto Sans ascender: with a 1.36 line height a smaller run moves down this much per point to share the baseline.
const ASCENT = 1.069;
const RADIUS = 6;
const INNER_RADIUS = RADIUS - 0.5;

const TONES: Partial<Record<CellTone, Style>> = {
  // The chip reaches into the cell padding, so its text lines up with plain values.
  fail: {
    color: C.red,
    backgroundColor: C.redTint,
    borderRadius: 3,
    paddingHorizontal: 3,
    marginHorizontal: -3,
  },
  struck: { color: C.muted, textDecoration: "line-through" },
  muted: { color: C.muted },
  missed: {
    color: C.amber,
    backgroundColor: C.amberTint,
    borderRadius: 6,
    paddingHorizontal: 5,
  },
  open: {
    color: C.muted,
    backgroundColor: C.greyTint,
    borderRadius: 6,
    paddingHorizontal: 5,
  },
  failed: { color: C.red },
  voided: { color: C.muted },
};

const ICONS = new Set<CellTone>(["done", "failed", "voided"]);

function StatusIcon({ tone, size }: { tone: CellTone; size: number }) {
  const color = tone === "done" ? C.green : tone === "failed" ? C.red : C.muted;
  return (
    <Svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      style={{ marginRight: 3 }}
    >
      {tone === "done" ? (
        <Path
          d="M20 6 9 17l-5-5"
          stroke={color}
          strokeWidth={3}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : (
        <>
          <Circle
            cx={12}
            cy={12}
            r={10}
            stroke={color}
            strokeWidth={2.5}
            fill="none"
          />
          <Path
            d={tone === "failed" ? "M12 8v4M12 16h.01" : "m4.9 4.9 14.2 14.2"}
            stroke={color}
            strokeWidth={2.5}
            fill="none"
            strokeLinecap="round"
          />
        </>
      )}
    </Svg>
  );
}

function Line({
  text,
  size,
  lineH,
  right = false,
  style,
  icon,
}: {
  text: string;
  size: number;
  lineH: number;
  right?: boolean;
  style?: Style;
  icon?: CellTone;
}) {
  // A bare Text halves the node count; only an icon or a chip needs the row around it.
  if (!icon && !style?.backgroundColor) {
    return (
      <Text
        style={[
          {
            height: lineH,
            paddingTop: (lineH - size * TEXT_LINE_HEIGHT) / 2,
            lineHeight: TEXT_LINE_HEIGHT,
            fontSize: size,
            textAlign: right ? "right" : "left",
          },
          style ?? {},
        ]}
      >
        {text}
      </Text>
    );
  }
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        height: lineH,
        justifyContent: right ? "flex-end" : "flex-start",
      }}
    >
      {icon ? <StatusIcon tone={icon} size={size - 0.5} /> : null}
      <Text
        style={[
          { flexShrink: 0, lineHeight: TEXT_LINE_HEIGHT, fontSize: size },
          style ?? {},
        ]}
      >
        {text}
      </Text>
    </View>
  );
}

/** The norm's value in the accent colour, its label as quiet as the column title. */
function NormLine({
  line,
  label,
  size,
  lineH,
  right,
}: {
  line: string;
  label: string | null;
  size: number;
  lineH: number;
  right: boolean;
}) {
  const labelled = label !== null && line.startsWith(label);
  return (
    <Text
      style={{
        height: lineH,
        paddingTop: (lineH - size * TEXT_LINE_HEIGHT) / 2,
        lineHeight: TEXT_LINE_HEIGHT,
        fontSize: size,
        textAlign: right ? "right" : "left",
        fontWeight: 600,
        color: C.primary,
      }}
    >
      {labelled ? (
        <>
          <Text style={{ fontWeight: 400, color: C.headFg }}>{label}</Text>
          {line.slice(label.length)}
        </>
      ) : (
        line
      )}
    </Text>
  );
}

export function Cell({
  cell,
  m,
  right,
  color,
}: {
  cell: LaidCell;
  m: Metrics;
  right: boolean;
  color: string;
}) {
  const tone = cell.tone ? (TONES[cell.tone] ?? {}) : {};
  return (
    <>
      {cell.lines.map((line, index) => (
        <Line
          key={index}
          text={line}
          size={m.size}
          lineH={m.lineH}
          right={right}
          style={{ fontWeight: cell.weight, color, ...tone }}
          {...(index === 0 && cell.tone && ICONS.has(cell.tone)
            ? { icon: cell.tone }
            : {})}
        />
      ))}
      {cell.sub ? (
        <Line
          text={cell.sub}
          size={m.size - 1.5}
          lineH={m.lineH}
          right={right}
          style={{ color: C.muted }}
        />
      ) : null}
    </>
  );
}

/** Blocks under a row, ruled on the left: red for what was done about a failure. */
export function Notes({
  notes,
  m,
  left,
  right,
}: {
  notes: LaidNote[];
  m: Metrics;
  left: number;
  right: number;
}) {
  if (notes.length === 0) return null;
  return (
    <View
      style={{
        paddingLeft: left,
        paddingRight: right,
        paddingTop: NOTE.top,
        paddingBottom: NOTE.bottom,
      }}
    >
      {notes.map((note, index) => {
        const action = note.kind === "action";
        return (
          <View
            key={index}
            style={{
              height: note.h,
              flexDirection: "row",
              marginTop: index === 0 ? 0 : NOTE.gap,
              backgroundColor: C.white,
              borderRadius: 3,
              borderWidth: 0.5,
              borderColor: action ? C.actionBorder : C.noteBorder,
            }}
          >
            <View
              style={{
                width: NOTE.rule,
                backgroundColor: action ? C.red : C.rule,
                borderTopLeftRadius: 3,
                borderBottomLeftRadius: 3,
              }}
            />
            <View
              style={{
                paddingHorizontal: NOTE.padX,
                paddingVertical: NOTE.padY,
              }}
            >
              {note.lines.map((line, lineIndex) => {
                const label = {
                  fontWeight: 600,
                  color: action ? C.redDark : C.fg,
                } as const;
                return (
                  <View
                    key={lineIndex}
                    style={{
                      flexDirection: "row",
                      height: m.noteLineH,
                      alignItems: "center",
                    }}
                  >
                    <Text
                      style={{
                        flexShrink: 0,
                        lineHeight: TEXT_LINE_HEIGHT,
                        fontSize: m.note,
                        color: note.tone === "muted" ? C.muted : C.fg,
                      }}
                    >
                      {lineIndex === 0 && note.label ? (
                        <Text style={label}>{`${note.label}: `}</Text>
                      ) : null}
                      <Text
                        style={
                          lineIndex < note.labelLines
                            ? label
                            : note.tone === "fail"
                              ? { color: C.red, fontWeight: 600 }
                              : {}
                        }
                      >
                        {line}
                      </Text>
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>
        );
      })}
    </View>
  );
}

type Placed = Pick<LeadSegment, "text" | "size" | "weight" | "x" | "muted"> & {
  color?: string;
};

/** Pieces placed at the x the layout measured, so a wrapped line is drawn exactly as planned. */
export function Segments({
  lines,
  lineH,
  color,
}: {
  lines: Placed[][];
  lineH: number;
  color: string;
}) {
  return (
    <>
      {lines.map((line, index) => {
        const largest = Math.max(...line.map((segment) => segment.size));
        return (
          <View key={index} style={{ height: lineH, position: "relative" }}>
            {line.map((segment, part) => (
              <Text
                key={part}
                style={{
                  position: "absolute",
                  left: segment.x,
                  top: ASCENT * (largest - segment.size),
                  fontSize: segment.size,
                  fontWeight: segment.weight,
                  lineHeight: TEXT_LINE_HEIGHT,
                  color: segment.color ?? (segment.muted ? C.muted : color),
                }}
              >
                {segment.text}
              </Text>
            ))}
          </View>
        );
      })}
    </>
  );
}

function SectionHeading({
  section,
  continued,
}: {
  section: LaidSection;
  continued: boolean;
}) {
  if (!section.heading) return null;
  const lineH = HEADING.title * 1.4;
  const lines = section.headingLines.map((line) =>
    line
      .filter((segment) => continued || segment.role !== "continued")
      .map((segment) =>
        segment.role === "norm" ? { ...segment, color: C.primary } : segment,
      ),
  );
  return (
    <View
      style={{
        height: section.headingH,
        justifyContent: "center",
        paddingHorizontal: HEADING.padX,
      }}
    >
      <Segments lines={lines} lineH={lineH} color={C.fg} />
    </View>
  );
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <View
      style={{
        borderWidth: FRAME,
        borderColor: C.border,
        borderRadius: RADIUS,
      }}
    >
      {children}
    </View>
  );
}

type Fragment = {
  section: LaidSection;
  items: LaidSection["items"];
  continued: boolean;
};

function SubRow({
  item,
  m,
  last,
}: {
  item: LaidSub;
  m: Metrics;
  last: boolean;
}) {
  return (
    <View
      style={{
        height: item.h,
        justifyContent: "center",
        backgroundColor: C.sub,
        paddingHorizontal: m.padX,
        ...(last
          ? {
              borderBottomLeftRadius: INNER_RADIUS,
              borderBottomRightRadius: INNER_RADIUS,
            }
          : { borderBottomWidth: 0.5, borderBottomColor: C.border }),
      }}
    >
      {item.lines.map((line, index) => (
        <Line
          key={index}
          text={line}
          size={m.size}
          lineH={m.lineH}
          style={{ fontWeight: 700, color: C.subFg }}
        />
      ))}
    </View>
  );
}

export function TableFragment({
  layout,
  fragment,
  labels,
}: {
  layout: TableLayout;
  fragment: Fragment;
  labels: JournalPdfLabels;
}) {
  const { m, widths, columns, headLines } = layout;
  const { section, items } = fragment;
  const right = (c: number) => columns[c]!.align === "right";

  return (
    <Frame>
      <SectionHeading section={section} continued={fragment.continued} />
      <View
        style={{
          height: section.headerH,
          backgroundColor: C.head,
          borderBottomWidth: 0.75,
          borderBottomColor: C.border,
          ...(section.heading
            ? {}
            : {
                borderTopLeftRadius: INNER_RADIUS,
                borderTopRightRadius: INNER_RADIUS,
              }),
        }}
      >
        <View style={{ flexDirection: "row", paddingTop: 5 }}>
          {headLines.map((lines, c) => (
            <View
              key={c}
              style={{ width: widths[c], paddingHorizontal: m.padX }}
            >
              {lines.map((line, index) => (
                <Line
                  key={index}
                  text={line}
                  size={m.head}
                  lineH={m.headLineH}
                  right={right(c)}
                  style={{ fontWeight: 600, color: C.headFg }}
                />
              ))}
            </View>
          ))}
        </View>
        {section.normLines ? (
          <View
            style={{
              flexDirection: "row",
              position: "absolute",
              bottom: 4,
              left: 0,
            }}
          >
            {section.normLines.map((lines, c) => (
              <View
                key={c}
                style={{ width: widths[c], paddingHorizontal: m.padX }}
              >
                {lines.map((line, index) => (
                  <NormLine
                    key={index}
                    line={line}
                    label={index === 0 ? labels.norm : null}
                    size={m.head}
                    lineH={m.headLineH}
                    right={right(c)}
                  />
                ))}
              </View>
            ))}
          </View>
        ) : null}
      </View>

      {items.map((item, index) => {
        const last = index === items.length - 1;
        if (item.kind === "sub")
          return <SubRow key={index} item={item} m={m} last={last} />;
        if (item.kind !== "row") return null;
        const row: LaidRow = item;
        const showLead = showsLead(items, index);
        const next = items[index + 1];
        return (
          <View
            key={index}
            style={{
              height: row.h,
              ...(last
                ? {
                    borderBottomLeftRadius: INNER_RADIUS,
                    borderBottomRightRadius: INNER_RADIUS,
                  }
                : {
                    borderBottomWidth: 0.5,
                    borderBottomColor:
                      next?.kind === "row" && next.repeat
                        ? C.borderSoft
                        : C.border,
                  }),
            }}
          >
            {row.cellsH > 0 ? (
              <View style={{ flexDirection: "row", paddingVertical: m.padY }}>
                {row.cells.map((cell, c) => (
                  <View
                    key={c}
                    style={{
                      width: widths[c],
                      paddingLeft: m.padX + (c === 0 ? row.indent : 0),
                      paddingRight: m.padX,
                    }}
                  >
                    {cell && (c > 0 || showLead) ? (
                      <Cell
                        cell={cell}
                        m={m}
                        right={right(c)}
                        color={columns[c]!.muted ? C.muted : C.fg}
                      />
                    ) : null}
                  </View>
                ))}
              </View>
            ) : null}
            <Notes
              notes={row.notes}
              m={m}
              left={row.fullWidth ? m.padX : layout.noteIndent + m.padX}
              right={m.padX}
            />
          </View>
        );
      })}
    </Frame>
  );
}

export function CardFragment({
  layout,
  fragment,
}: {
  layout: CardLayout;
  fragment: Fragment;
}) {
  const { m, pad, gap, pairW, labelSize, labelLineH, leadLineH } = layout;
  const { section, items } = fragment;

  return (
    <Frame>
      <SectionHeading section={section} continued={fragment.continued} />
      {items.map((item, index) => {
        const last = index === items.length - 1;
        if (item.kind === "sub")
          return <SubRow key={index} item={item} m={m} last={last} />;
        if (item.kind === "row") {
          return (
            <View
              key={index}
              style={{ height: item.h, paddingHorizontal: pad }}
            >
              <Notes notes={item.notes} m={m} left={0} right={0} />
            </View>
          );
        }
        if (item.kind !== "card") return null;
        const card: LaidCard = item;
        return (
          <View
            key={index}
            style={{
              height: card.h,
              paddingHorizontal: pad,
              ...(last
                ? {}
                : { borderBottomWidth: 0.75, borderBottomColor: C.rule }),
            }}
          >
            {card.cellsH > 0 ? (
              <View style={{ height: card.cellsH, paddingTop: 7 }}>
                {card.lead.length > 0 ? (
                  <View style={{ marginBottom: 4 }}>
                    <Segments
                      lines={card.lead}
                      lineH={leadLineH}
                      color={C.fg}
                    />
                  </View>
                ) : (
                  <View style={{ height: 4 }} />
                )}
                {card.grid.map((row, r) => (
                  <View key={r} style={{ flexDirection: "row", height: row.h }}>
                    {row.pairs.map((pair, p) => (
                      <View
                        key={p}
                        style={{
                          width: pairW,
                          marginRight: p < row.pairs.length - 1 ? gap : 0,
                        }}
                      >
                        {pair.label.map((line, l) => (
                          <Line
                            key={l}
                            text={line}
                            size={labelSize}
                            lineH={labelLineH}
                            style={{ fontWeight: 600, color: C.muted }}
                          />
                        ))}
                        <Cell
                          cell={pair.value}
                          m={m}
                          right={false}
                          color={C.fg}
                        />
                      </View>
                    ))}
                  </View>
                ))}
              </View>
            ) : null}
            <Notes notes={card.notes} m={m} left={0} right={0} />
          </View>
        );
      })}
    </Frame>
  );
}
