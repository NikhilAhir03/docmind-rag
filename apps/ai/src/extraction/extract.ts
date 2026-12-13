import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';

export interface ExtractedPage {
  /** 1-based page number for PDFs; null when the format has no pages. */
  page: number | null;
  text: string;
}

export class UnsupportedDocumentError extends Error {}

export class EmptyDocumentError extends Error {
  constructor() {
    super('No text could be extracted. Scanned PDFs (images only) are not supported yet.');
  }
}

/** Collapses runs of spaces, keeps paragraph breaks, removes hyphenation at line ends. */
export function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/­/g, '')
    .replace(/(\w)-\n(\w)/g, '$1$2')
    .replace(/[ \t\f\v ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function extractPages(data: Buffer, mimeType: string): Promise<ExtractedPage[]> {
  let pages: ExtractedPage[];

  switch (mimeType) {
    case 'application/pdf': {
      const pdf = await getDocumentProxy(new Uint8Array(data));
      const { text } = await extractText(pdf, { mergePages: false });
      pages = text.map((t, i) => ({ page: i + 1, text: normalizeText(t) }));
      break;
    }
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
      const { value } = await mammoth.extractRawText({ buffer: data });
      pages = [{ page: null, text: normalizeText(value) }];
      break;
    }
    case 'text/plain':
    case 'text/markdown':
      pages = [{ page: null, text: normalizeText(data.toString('utf8')) }];
      break;
    default:
      throw new UnsupportedDocumentError(`Unsupported file type: ${mimeType}`);
  }

  pages = pages.filter((p) => p.text.length > 0);
  if (pages.length === 0) throw new EmptyDocumentError();
  return pages;
}
