'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import CreatorEditor from '@/components/CreatorEditor';
import { ContentDocument, ContentDocumentRow, normalizeDocument } from '@/lib/contentTypes';
import { isSupabaseConfigured, supabase } from '@/lib/supabaseClient';

type LoadState = 'loading' | 'ready' | 'error';

export default function DocumentEditorPage() {
  const router = useRouter();
  const params = useParams<{ documentId: string }>();
  const documentId = useMemo(() => params?.documentId ?? '', [params]);
  const [document, setDocument] = useState<ContentDocument | null>(null);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [errorMessage, setErrorMessage] = useState('');

  const loadDocument = useCallback(async () => {
    if (!supabase || !documentId) return;

    setLoadState('loading');
    setErrorMessage('');

    const { data, error } = await supabase
      .from('content_documents')
      .select('id,title,description,content,created_at,updated_at')
      .eq('id', documentId)
      .single();

    if (error) {
      setLoadState('error');
      setErrorMessage(error.message);
      return;
    }

    setDocument(normalizeDocument(data as ContentDocumentRow));
    setLoadState('ready');
  }, [documentId]);

  useEffect(() => {
    if (isSupabaseConfigured) {
      void loadDocument();
    }
  }, [loadDocument]);

  if (!isSupabaseConfigured) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-5xl items-center px-4 py-10 sm:px-6 lg:px-8">
        <section className="w-full rounded-[2rem] border border-white/70 bg-white/90 p-6 shadow-soft backdrop-blur sm:p-8">
          <p className="text-sm font-bold uppercase tracking-[0.25em] text-slate-400">Setup needed</p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">Connect Supabase first</h1>
          <p className="mt-4 max-w-3xl text-base leading-7 text-slate-600">
            Add <code className="rounded bg-slate-100 px-1.5 py-0.5">NEXT_PUBLIC_SUPABASE_URL</code> and{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> to{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5">.env.local</code>, then restart the dev server.
          </p>
        </section>
      </main>
    );
  }

  if (loadState === 'loading') {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-5xl items-center px-4 py-10 sm:px-6 lg:px-8">
        <section className="w-full rounded-[2rem] border border-white/70 bg-white/90 p-8 text-center shadow-soft backdrop-blur">
          <p className="text-sm font-semibold text-slate-500">Loading document...</p>
        </section>
      </main>
    );
  }

  if (loadState === 'error' || !document) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-5xl items-center px-4 py-10 sm:px-6 lg:px-8">
        <section className="w-full rounded-[2rem] border border-red-100 bg-white/90 p-8 shadow-soft backdrop-blur">
          <p className="text-sm font-bold uppercase tracking-[0.25em] text-red-400">Document error</p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-slate-950">Could not open this document</h1>
          <p className="mt-3 text-sm leading-6 text-slate-600">{errorMessage || 'This document may not exist anymore.'}</p>
          <button
            type="button"
            onClick={() => router.push('/')}
            className="mt-5 rounded-2xl border border-slate-900 bg-slate-950 px-4 py-2 text-sm font-bold text-white transition hover:bg-slate-800"
          >
            Back to documents
          </button>
        </section>
      </main>
    );
  }

  return (
    <CreatorEditor
      document={document}
      onBack={() => router.push('/')}
      onDocumentSaved={(updatedDocument) => setDocument(updatedDocument)}
    />
  );
}
