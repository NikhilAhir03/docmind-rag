import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EmptyDocumentError, extractPages, normalizeText, UnsupportedDocumentError } from './extract.js';

const corpus = (name: string) => readFileSync(resolve(__dirname, '../../../../eval/corpus', name));

describe('extractPages', () => {
  it('extracts PDF text page by page', async () => {
    const pages = await extractPages(corpus('northwind-handbook.pdf'), 'application/pdf');
    expect(pages).toHaveLength(5);
    expect(pages[1].page).toBe(2);
    expect(pages[1].text).toContain('24 days of paid annual leave');
    expect(pages[2].text).toContain('meal allowance');
  });

  it('extracts DOCX text', async () => {
    const [page] = await extractPages(
      corpus('greenleaf-cafe-faq.docx'),
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    expect(page.page).toBeNull();
    expect(page.text).toContain('After 9 stamps');
  });

  it('reads Markdown and plain text', async () => {
    const [page] = await extractPages(corpus('aurora-h5-guide.md'), 'text/markdown');
    expect(page.text).toContain('E-204');
  });

  it('rejects unsupported and empty files', async () => {
    await expect(extractPages(Buffer.from('x'), 'image/png')).rejects.toBeInstanceOf(UnsupportedDocumentError);
    await expect(extractPages(Buffer.from('   \n '), 'text/plain')).rejects.toBeInstanceOf(EmptyDocumentError);
  });

  it('normalizes whitespace and line-break hyphenation', () => {
    expect(normalizeText('Hello   world\r\n\n\n\nthe docu-\nment')).toBe('Hello world\n\nthe document');
  });
});
