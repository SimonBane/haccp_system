import {
  Document,
  Font,
  Page,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer";
import type { DeviationRow } from "../../lib/deviation-rows";
import type { JournalDocument } from "../../lib/journal-document";
import { deviationsTable, journalTable } from "../../lib/pdf/adapters";
import {
  PDF_FONT_FAMILY,
  PDF_FONT_SCRIPTS,
  PDF_FONT_WEIGHTS,
  pdfFontFile,
} from "../../lib/pdf/fonts";
import {
  FRAME,
  LINE_HEIGHT,
  PAGE_PAD,
  SECTION_GAP,
  SIGN_OFF_H,
  pageBody,
} from "../../lib/pdf/geometry";
import {
  RUNNING,
  TITLE,
  planJournal,
  type PlannedJournal,
} from "../../lib/pdf/journal-layout";
import type { JournalPdfLabels } from "../../lib/pdf/labels";
import type { PageBlock } from "../../lib/pdf/paginate";
import { CardFragment, Segments, TableFragment } from "./pdf-fragments";
import { PDF_COLORS as C } from "./pdf-theme";

export type { JournalPdfLabels };

export type JournalPdfProps = {
  labels: JournalPdfLabels;
  /** "Organization · Location · Period", under every title so a filed sheet stands alone. */
  context: string;
  documents: JournalDocument[];
  deviations: DeviationRow[] | null;
};

PDF_FONT_SCRIPTS.forEach((script, index) => {
  Font.register({
    family: PDF_FONT_FAMILY[index]!,
    fonts: PDF_FONT_WEIGHTS.map((fontWeight) => ({
      src: pdfFontFile(script, fontWeight),
      fontWeight,
    })),
  });
});
// Hyphenating Bulgarian words mid-cell reads as a typo on paper.
Font.registerHyphenationCallback((word) => [word]);

/** Every journal, then the deviations when there are any, each planned to whole pages. */
export function planJournalPdf(props: JournalPdfProps): PlannedJournal[] {
  const { labels, context } = props;
  const journals = props.documents.map((document) =>
    planJournal(journalTable(document, labels), {
      title: document.name,
      subtitle: `${context} · ${labels.entryCount(document.summary.total)}`,
      running: { name: document.name, context },
      signOff: true,
    }),
  );
  if (!props.deviations || props.deviations.length === 0) return journals;
  return [
    ...journals,
    planJournal(deviationsTable(props.deviations, labels), {
      title: labels.deviationsTitle,
      subtitle: context,
      running: { name: labels.deviationsTitle, context },
      signOff: false,
    }),
  ];
}

const pageStyle = {
  fontFamily: PDF_FONT_FAMILY,
  fontSize: 8.5,
  color: C.fg,
  paddingTop: PAGE_PAD.top,
  paddingBottom: PAGE_PAD.bottom,
  paddingHorizontal: PAGE_PAD.x,
};

function Footer({
  labels,
  page,
  total,
}: {
  labels: JournalPdfLabels;
  page: number;
  total: number;
}) {
  return (
    <View
      fixed
      style={{
        position: "absolute",
        bottom: 20,
        left: PAGE_PAD.x,
        right: PAGE_PAD.x,
        paddingTop: 5,
        borderTopWidth: 0.75,
        borderTopColor: C.border,
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
      }}
    >
      <Text style={{ fontSize: 8.5, fontWeight: 700, color: C.primary }}>
        {labels.brand}
      </Text>
      {/* Numbered per journal: each one is filed in its own section of the binder. */}
      {total > 0 ? (
        <Text style={{ fontSize: 7.5, color: C.muted }}>
          {labels.page(page, total)}
        </Text>
      ) : null}
    </View>
  );
}

function Title({
  lines,
  size,
  weight,
  color,
  lineH,
}: {
  lines: string[];
  size: number;
  weight: 400 | 700;
  color: string;
  lineH: number;
}) {
  return (
    <>
      {lines.map((line, index) => (
        <View key={index} style={{ height: lineH, justifyContent: "center" }}>
          <Text
            style={{
              fontSize: size,
              fontWeight: weight,
              color,
              lineHeight: 1.36,
              flexShrink: 0,
            }}
          >
            {line}
          </Text>
        </View>
      ))}
    </>
  );
}

function Block({
  block,
  planned,
  labels,
}: {
  block: PageBlock;
  planned: PlannedJournal;
  labels: JournalPdfLabels;
}) {
  const { layout } = planned;
  switch (block.type) {
    case "title":
      return (
        <View style={{ height: planned.titleH }}>
          <Title
            lines={planned.titleLines}
            size={TITLE.size}
            weight={700}
            color={C.fg}
            lineH={TITLE.lineH}
          />
          <View style={{ marginTop: TITLE.gap }}>
            <Title
              lines={planned.subtitleLines}
              size={TITLE.subtitleSize}
              weight={400}
              color={C.muted}
              lineH={TITLE.subtitleSize * LINE_HEIGHT}
            />
          </View>
        </View>
      );
    case "running":
      return (
        <View style={{ height: planned.runningH }}>
          <Segments
            lines={planned.running}
            lineH={RUNNING.size * LINE_HEIGHT}
            color={C.fg}
          />
        </View>
      );
    case "fragment":
      return layout.mode === "table" ? (
        <TableFragment layout={layout} fragment={block} labels={labels} />
      ) : (
        <CardFragment layout={layout} fragment={block} />
      );
    case "gap":
      return <View style={{ height: SECTION_GAP }} />;
    case "signOff":
      return (
        <View
          style={{
            height: SIGN_OFF_H,
            paddingTop: 16,
            paddingHorizontal: FRAME,
            flexDirection: "row",
            gap: 24,
          }}
        >
          {[
            { label: labels.checkedBy, flex: 2 },
            { label: labels.signatureDate, flex: 1 },
          ].map(({ label, flex }) => (
            <Text
              key={label}
              style={{
                flex,
                borderTopWidth: 0.75,
                borderTopColor: C.fg,
                paddingTop: 4,
                fontSize: 7.5,
                color: C.muted,
              }}
            >
              {label}
            </Text>
          ))}
        </View>
      );
  }
}

function PlannedPages({
  planned,
  labels,
}: {
  planned: PlannedJournal;
  labels: JournalPdfLabels;
}) {
  const orientation = planned.layout.orientation;
  return (
    <>
      {planned.pages.map((blocks, index) => (
        // Planned to whole pages already: react-pdf's own split would only lay each page out again.
        <Page
          key={index}
          size="A4"
          orientation={orientation}
          style={pageStyle}
          wrap={false}
        >
          <View style={{ height: pageBody(orientation).h }}>
            {blocks.map((block, part) => (
              <Block
                key={part}
                block={block}
                planned={planned}
                labels={labels}
              />
            ))}
          </View>
          <Footer
            labels={labels}
            page={index + 1}
            total={planned.pages.length}
          />
        </Page>
      ))}
    </>
  );
}

function MessagePage({
  labels,
  title,
  context,
  message,
}: {
  labels: JournalPdfLabels;
  title: string;
  context: string;
  message: string;
}) {
  return (
    <Page size="A4" style={pageStyle}>
      <Text style={{ fontSize: TITLE.size, fontWeight: 700 }}>{title}</Text>
      <Text
        style={{
          fontSize: TITLE.subtitleSize,
          color: C.muted,
          marginTop: TITLE.gap,
          marginBottom: TITLE.after,
        }}
      >
        {context}
      </Text>
      <Text>{message}</Text>
      <Footer labels={labels} page={1} total={1} />
    </Page>
  );
}

function JournalPdf(props: JournalPdfProps) {
  const { labels, context } = props;
  const planned = planJournalPdf(props);
  return (
    <Document title={labels.documentTitle} creator={labels.brand}>
      {props.documents.length === 0 ? (
        <MessagePage
          labels={labels}
          title={labels.empty.title}
          context={context}
          message={labels.empty.description}
        />
      ) : null}
      {planned.map((journal, index) => (
        <PlannedPages key={index} planned={journal} labels={labels} />
      ))}
      {props.deviations?.length === 0 ? (
        <MessagePage
          labels={labels}
          title={labels.deviationsTitle}
          context={context}
          message={labels.deviationsEmpty}
        />
      ) : null}
    </Document>
  );
}

export function renderJournalPdf(props: JournalPdfProps): Promise<Buffer> {
  return renderToBuffer(<JournalPdf {...props} />);
}
