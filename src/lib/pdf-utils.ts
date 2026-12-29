import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export interface ExtractedPdfMeta {
  pageCount: number;
  title: string;
  author: string;
}

export async function extractPdfMetadata(buffer: Buffer): Promise<ExtractedPdfMeta> {
  const pdf = await PDFDocument.load(buffer, { ignoreEncryption: false });
  const pageCount = pdf.getPageCount();
  if (pageCount < 1) {
    throw new Error('This PDF contains no readable pages.');
  }
  return {
    pageCount,
    title: (pdf.getTitle() ?? '').trim().slice(0, 200),
    author: (pdf.getAuthor() ?? '').trim().slice(0, 200),
  };
}

export interface StudyPdfSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
  formula?: string;
}

export interface StudyPdfSpec {
  title: string;
  subtitle: string;
  courseCode: string;
  subject: string;
  university: string;
  semester: string;
  author: string;
  category: string;
  pages: StudyPdfSection[][];
}

function wrapText(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if ((current + ' ' + word).trim().length <= maxChars) {
      current = (current + ' ' + word).trim();
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function generateStudyPdfBuffer(spec: StudyPdfSpec): Promise<{
  buffer: Buffer;
  pageCount: number;
}> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(spec.title);
  pdfDoc.setAuthor(spec.author);
  pdfDoc.setSubject(`${spec.courseCode} - ${spec.subject}`);
  pdfDoc.setCreator('StudyVault Academic Archive');

  const serifBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
  const serif = await pdfDoc.embedFont(StandardFonts.TimesRoman);
  const sans = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const sansBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const mono = await pdfDoc.embedFont(StandardFonts.Courier);

  const ink = rgb(0.11, 0.1, 0.09);
  const muted = rgb(0.4, 0.38, 0.36);
  const accent = rgb(0.12, 0.23, 0.54); // Deep Lapis
  const rule = rgb(0.84, 0.82, 0.78);
  const tintBg = rgb(0.96, 0.95, 0.93);

  const pageWidth = 612;
  const pageHeight = 792;
  const margin = 58;
  const contentWidth = pageWidth - margin * 2;
  const totalPages = spec.pages.length + 1;

  // Cover page
  const cover = pdfDoc.addPage([pageWidth, pageHeight]);
  cover.drawRectangle({
    x: 0,
    y: pageHeight - 10,
    width: pageWidth,
    height: 10,
    color: accent,
  });

  cover.drawText(`${spec.university.toUpperCase()}  ·  ${spec.semester.toUpperCase()}`, {
    x: margin,
    y: pageHeight - 76,
    size: 9,
    font: sansBold,
    color: muted,
  });

  cover.drawLine({
    start: { x: margin, y: pageHeight - 92 },
    end: { x: pageWidth - margin, y: pageHeight - 92 },
    thickness: 0.75,
    color: rule,
  });

  cover.drawText(`${spec.courseCode}  —  ${spec.category}`, {
    x: margin,
    y: pageHeight - 170,
    size: 11,
    font: sansBold,
    color: accent,
  });

  const titleLines = wrapText(spec.title, 34);
  let y = pageHeight - 216;
  for (const line of titleLines) {
    cover.drawText(line, {
      x: margin,
      y,
      size: 28,
      font: serifBold,
      color: ink,
    });
    y -= 36;
  }

  y -= 12;
  for (const line of wrapText(spec.subtitle, 68)) {
    cover.drawText(line, {
      x: margin,
      y,
      size: 13,
      font: serif,
      color: muted,
    });
    y -= 20;
  }

  // Metadata box at bottom of cover
  const boxY = 140;
  cover.drawRectangle({
    x: margin,
    y: boxY,
    width: contentWidth,
    height: 120,
    color: tintBg,
    borderColor: rule,
    borderWidth: 0.75,
  });

  const metaRows = [
    ['Subject', spec.subject],
    ['Course Code', spec.courseCode],
    ['Institution', spec.university],
    ['Prepared By', spec.author],
    ['Length', `${totalPages} pages`],
  ];
  let my = boxY + 94;
  for (const [label, value] of metaRows) {
    cover.drawText(label, {
      x: margin + 20,
      y: my,
      size: 9.5,
      font: sansBold,
      color: muted,
    });
    cover.drawText(value, {
      x: margin + 120,
      y: my,
      size: 9.5,
      font: sans,
      color: ink,
    });
    my -= 18;
  }

  cover.drawText('StudyVault Public Academic Repository', {
    x: margin,
    y: 44,
    size: 8.5,
    font: sans,
    color: muted,
  });
  cover.drawText(`Page 1 of ${totalPages}`, {
    x: pageWidth - margin - 60,
    y: 44,
    size: 8.5,
    font: sans,
    color: muted,
  });

  // Content pages
  spec.pages.forEach((sections, index) => {
    const pageNum = index + 2;
    const page = pdfDoc.addPage([pageWidth, pageHeight]);

    page.drawText(`${spec.courseCode} · ${spec.title}`, {
      x: margin,
      y: pageHeight - 40,
      size: 8.5,
      font: sans,
      color: muted,
    });
    page.drawLine({
      start: { x: margin, y: pageHeight - 50 },
      end: { x: pageWidth - margin, y: pageHeight - 50 },
      thickness: 0.5,
      color: rule,
    });

    let cy = pageHeight - 86;

    for (const sec of sections) {
      if (cy < 120) break;
      page.drawText(sec.heading, {
        x: margin,
        y: cy,
        size: 14,
        font: serifBold,
        color: accent,
      });
      cy -= 24;

      for (const para of sec.paragraphs) {
        for (const line of wrapText(para, 82)) {
          if (cy < 84) break;
          page.drawText(line, {
            x: margin,
            y: cy,
            size: 10.5,
            font: serif,
            color: ink,
          });
          cy -= 15.5;
        }
        cy -= 8;
      }

      if (sec.formula && cy > 110) {
        page.drawRectangle({
          x: margin,
          y: cy - 26,
          width: contentWidth,
          height: 36,
          color: tintBg,
          borderColor: rule,
          borderWidth: 0.6,
        });
        page.drawText(sec.formula, {
          x: margin + 16,
          y: cy - 12,
          size: 10.5,
          font: mono,
          color: ink,
        });
        cy -= 46;
      }

      if (sec.bullets) {
        for (const bullet of sec.bullets) {
          const wrapped = wrapText(bullet, 76);
          for (let li = 0; li < wrapped.length; li++) {
            if (cy < 84) break;
            if (li === 0) {
              page.drawText('-', {
                x: margin + 6,
                y: cy,
                size: 10.5,
                font: sansBold,
                color: accent,
              });
            }
            page.drawText(wrapped[li], {
              x: margin + 20,
              y: cy,
              size: 10,
              font: sans,
              color: ink,
            });
            cy -= 15;
          }
          cy -= 4;
        }
      }

      cy -= 16;
    }

    page.drawLine({
      start: { x: margin, y: 58 },
      end: { x: pageWidth - margin, y: 58 },
      thickness: 0.5,
      color: rule,
    });
    page.drawText(`${spec.university} · ${spec.semester}`, {
      x: margin,
      y: 42,
      size: 8.5,
      font: sans,
      color: muted,
    });
    page.drawText(`Page ${pageNum} of ${totalPages}`, {
      x: pageWidth - margin - 60,
      y: 42,
      size: 8.5,
      font: sans,
      color: muted,
    });
  });

  const bytes = await pdfDoc.save();
  return {
    buffer: Buffer.from(bytes),
    pageCount: totalPages,
  };
}
