import { NOT_FOUND_ANSWER } from '../llm/llm.js';
import { attributeCitations } from './attribution.js';
import type { Source } from './prompt.js';

const src = (n: number, content: string): Source => ({
  n,
  chunk_id: n,
  document_id: 1,
  document_name: 'Doc',
  page: n,
  content,
  score: 0,
});

const sources = [
  src(1, 'Every full-time employee receives 24 days of paid annual leave per calendar year.'),
  src(2, 'The daily meal allowance during business travel is INR 2,500 in India and EUR 45 in Portugal.'),
];

describe('attributeCitations', () => {
  it('adds the best-matching source to each uncited sentence', () => {
    expect(
      attributeCitations(
        'Full-time employees receive 24 days of paid annual leave. The meal allowance in Portugal is EUR 45.',
        sources,
      ),
    ).toBe('Full-time employees receive 24 days of paid annual leave [1]. The meal allowance in Portugal is EUR 45 [2].');
  });

  it('leaves sentences without a strong match alone', () => {
    expect(attributeCitations('I hope this helps you plan your trip.', sources)).toBeNull();
  });

  it('does nothing when the model already cited, said not found, or there are no sources', () => {
    expect(attributeCitations('You get 24 days [1].', sources)).toBeNull();
    expect(attributeCitations(NOT_FOUND_ANSWER, sources)).toBeNull();
    expect(attributeCitations('You get 24 days of annual leave.', [])).toBeNull();
  });

  it('handles a final sentence without punctuation', () => {
    expect(attributeCitations('Employees receive 24 days of paid annual leave', sources)).toBe(
      'Employees receive 24 days of paid annual leave [1]',
    );
  });
});
