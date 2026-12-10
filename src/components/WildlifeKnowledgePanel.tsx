import { useState, type FormEvent } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import type { AnimalDetection } from '../types/wildlife';
import { apiUrl } from '../utils/api';

interface KnowledgeFact {
  label: string;
  text: string;
  source: string;
}

interface KnowledgeResponse {
  answer?: string;
  facts?: KnowledgeFact[];
  sources?: string[];
  error?: string;
}

interface WildlifeKnowledgePanelProps {
  animal: AnimalDetection;
}

export function WildlifeKnowledgePanel({ animal }: WildlifeKnowledgePanelProps) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<KnowledgeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  async function askQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedQuestion = question.trim();
    if (!trimmedQuestion) return;

    setIsLoading(true);
    setError(null);
    setAnswer(null);
    try {
      const response = await fetch(apiUrl('/api/wildlife/knowledge'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ animal: animal.commonName, question: trimmedQuestion }),
      });
      const payload = (await response.json()) as KnowledgeResponse;
      if (!response.ok) {
        throw new Error(payload.error || 'Unable to retrieve species information.');
      }
      setAnswer(payload);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Unable to retrieve species information.'
      );
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <section className="border-t border-[#D7CEB8]/12 pt-4 space-y-3">
      <div>
        <h5 className="flex items-center gap-2 text-sm font-medium text-[#FAFAF5]">
          <Sparkles className="w-4 h-4 text-[#D6AC63]" />
          Ask the Wildlife Field Guide
        </h5>
        <p className="mt-1 text-xs text-[#D7CEB8]/75">
          Offline retrieval from the local species catalog and wildlife guide.
        </p>
      </div>
      <form onSubmit={askQuestion} className="flex flex-col sm:flex-row gap-2">
        <label className="sr-only" htmlFor={`wildlife-question-${animal.commonName}`}>
          Ask a question about {animal.commonName}
        </label>
        <input
          id={`wildlife-question-${animal.commonName}`}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          maxLength={500}
          placeholder={`Ask about ${animal.commonName}'s habitat, diet, or behavior...`}
          className="min-w-0 flex-1 bg-[#091711] border border-[#D7CEB8]/25 px-3 py-2 text-xs text-[#FAFAF5] placeholder:text-[#D7CEB8]/45 focus:outline-none focus:border-[#D6AC63]"
        />
        <button
          type="submit"
          disabled={isLoading || !question.trim()}
          className="inline-flex items-center justify-center gap-2 border border-[#D6AC63]/60 px-4 py-2 text-xs text-[#FAFAF5] hover:bg-[#D6AC63]/10 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
          {isLoading ? 'Searching' : 'Ask'}
        </button>
      </form>
      {error && (
        <p role="alert" className="text-xs text-rose-200">
          {error}
        </p>
      )}
      {answer && (
        <div className="space-y-2 border border-[#D7CEB8]/15 bg-[#091711]/50 p-3">
          <p className="text-xs leading-relaxed text-[#F3F0E5]">{answer.answer}</p>
          {!!answer.sources?.length && (
            <p className="text-[11px] text-[#D6AC63]">
              Sources: {answer.sources.join(', ')}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
