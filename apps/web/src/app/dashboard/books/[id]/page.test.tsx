import '@/test-support/fixture-api-base';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRouter, useParams } from 'next/navigation';
import BookDetailPage from './page';
import { childProfilesApi } from '@/lib/api/child-profiles';
import { CREDITS_UPDATED_EVENT } from '@/lib/credits-events';
import { SupportedLanguage, BookStatus, AgentStep } from '@book/types';
import type {
  BookDto,
  BookPreview,
  GeneratedImageEntry,
  GenerationDiagnosticsDto,
  GenerationProgressDto,
  IllustrationPlan,
  ImageGenerationResult,
  LatestGenerationAttemptDiagnostics,
  PagePlan,
  PublishedEditionDiagnostics,
  RunProviderUsageProjection,
} from '@book/types';

// ── Module mocks ──────────────────────────────────────────────────────────────

vi.mock('next/navigation', () => ({
  useParams: vi.fn(),
  useRouter: vi.fn(),
}));

vi.mock('next/link', () => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  default: ({ href, children, className }: any) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

vi.mock('@/lib/api/child-profiles', () => ({
  childProfilesApi: { list: vi.fn() },
}));

// ── Helpers ───────────────────────────────────────────────────────────────────

const MOCK_BOOK: BookDto = {
  id: 'book-1',
  userId: 'user-1',
  title: "Emma's Story",
  childName: 'Emma',
  childAge: 5,
  language: SupportedLanguage.English,
  theme: 'Friendship',
  educationalMessage: null,
  pageCount: 6,
  status: BookStatus.Created,
  createdAt: '2024-01-01T00:00:00.000Z',
  updatedAt: '2024-01-01T00:00:00.000Z',
};

function makeImageGenerationResult(bookId = 'book-1'): ImageGenerationResult {
  const coverEntry: GeneratedImageEntry = {
    id: `${bookId}-cover`,
    kind: 'cover',
    prompt: "A child named Emma on the cover of a children's book, watercolor style",
    provider: 'local_mock',
    status: 'complete',
    imageUrl: `/mock-images/${bookId}/cover.svg`,
    altText: "Cover illustration for Emma's Friendship Adventure",
    width: 768,
    height: 1024,
    seed: `${bookId}:cover:0`,
  };
  const page1Entry: GeneratedImageEntry = {
    id: `${bookId}-page-1`,
    kind: 'page',
    pageNumber: 1,
    prompt: 'A child with wavy brown hair, Emma discovering a glowing light.',
    provider: 'local_mock',
    status: 'complete',
    imageUrl: `/mock-images/${bookId}/page-1.svg`,
    altText: 'Page 1 illustration',
    width: 1024,
    height: 768,
    seed: `${bookId}:page:1`,
  };
  const page2Entry: GeneratedImageEntry = {
    id: `${bookId}-page-2`,
    kind: 'page',
    pageNumber: 2,
    prompt: 'A child with wavy brown hair, Emma and friend walking through mushrooms.',
    provider: 'local_mock',
    status: 'complete',
    imageUrl: `/mock-images/${bookId}/page-2.svg`,
    altText: 'Page 2 illustration',
    width: 1024,
    height: 768,
    seed: `${bookId}:page:2`,
  };
  const backCoverEntry: GeneratedImageEntry = {
    id: `${bookId}-back-cover`,
    kind: 'back_cover',
    prompt: "Back cover for Emma's Friendship Adventure, child-friendly decorative design",
    provider: 'local_mock',
    status: 'complete',
    imageUrl: `/mock-images/${bookId}/back-cover.svg`,
    altText: 'Back cover illustration',
    width: 768,
    height: 1024,
    seed: `${bookId}:back_cover:0`,
  };
  return {
    provider: 'local_mock',
    status: 'complete',
    images: [coverEntry, page1Entry, page2Entry, backCoverEntry],
    createdAt: '1970-01-01T00:00:00.000Z',
    imageByteProvider: 'mock',
  };
}

function makeBookPreview(childName = 'Emma'): BookPreview {
  return {
    title: `${childName}'s Friendship Adventure`,
    subtitle: 'A friendship story for Emma',
    cover: {
      title: `${childName}'s Friendship Adventure`,
      subtitle: 'A friendship story for Emma',
      childName,
      illustrationPrompt: `A child named ${childName} on the cover of a children's book, watercolor style`,
    },
    pages: [
      {
        pageNumber: 1,
        title: 'A Magical Discovery — Part 1',
        text: 'One sunny morning, Emma discovered something magical.',
        illustrationPrompt: `A child with wavy brown hair, ${childName} discovering a glowing light.`,
        layout: 'image_top_text_bottom',
        learningGoal: 'Through friendship, we learn kindness.',
      },
      {
        pageNumber: 2,
        title: 'A Magical Discovery — Part 2',
        text: `${childName} thought about friendship and took another brave step forward.`,
        illustrationPrompt: `A child with wavy brown hair, ${childName} and friend walking through mushrooms.`,
        layout: 'text_left_image_right',
        learningGoal: 'Through friendship, we learn kindness.',
      },
    ],
    backCover: {
      message: `The End! We hope ${childName} enjoyed this adventure. Keep exploring, keep dreaming!`,
      educationalSummary:
        'Through friendship, we learn the importance of courage, kindness, and believing in ourselves.',
    },
    metadata: {
      language: 'en',
      theme: 'Friendship',
      childAge: 5,
      totalPages: 2,
      generatedBy: 'LocalPipelineAgent',
    },
  };
}

function mockOk(body: unknown, status = 200): Response {
  return { ok: true, status, json: async () => body } as unknown as Response;
}

function mockError(status: number, message: string): Response {
  return { ok: false, status, json: async () => ({ message }) } as unknown as Response;
}

function mockErrorWithCode(status: number, message: string, code: string): Response {
  return { ok: false, status, json: async () => ({ message, code }) } as unknown as Response;
}

function mockPdfBlob(content = 'pdf-bytes', status = 200): Response {
  return {
    ok: true,
    status,
    blob: async () => new Blob([content], { type: 'application/pdf' }),
  } as unknown as Response;
}

function mockImageBlob(content = 'image-bytes', status = 200): Response {
  return {
    ok: true,
    status,
    blob: async () => new Blob([content], { type: 'image/png' }),
  } as unknown as Response;
}

function makeDiagnostics(
  overrides: Partial<GenerationDiagnosticsDto> = {},
): GenerationDiagnosticsDto {
  return {
    bookId: 'book-1',
    status: BookStatus.StoryDraft,
    publishedEdition: null,
    latestAttempt: null,
    latestJob: null,
    recentLogs: [],
    pdfStorage: { driver: 'local', keyPresent: false, previewAvailable: false },
    queue: {
      queueName: 'book-generation',
      workerCount: 1,
      counts: { waiting: 0, active: 0, completed: 0, failed: 0, delayed: 0 },
      stalledNoWorker: false,
    },
    ...overrides,
  };
}

const RUN_TIMESTAMPS = {
  createdAt: '2026-01-01T00:00:00.000Z',
  startedAt: null,
  completedAt: null,
  failedAt: null,
  cancelledAt: null,
};

function makeAttempt(
  overrides: Partial<LatestGenerationAttemptDiagnostics> = {},
): LatestGenerationAttemptDiagnostics {
  return {
    runId: 'run-b',
    kind: 'regenerate',
    status: 'running',
    retryOfRunId: null,
    deliveryAttempt: 1,
    currentStep: null,
    timestamps: RUN_TIMESTAMPS,
    runWallClockDurationMs: null,
    error: null,
    isPublishedSource: false,
    providerUsage: { availability: 'unavailable', reason: 'never_claimed' },
    ...overrides,
  };
}

function mockLedger(provider: 'mock' | 'openai', calls: number): RunProviderUsageProjection {
  return {
    availability: 'recorded',
    usage: {
      maxPaidCalls: 0,
      plannedPaidCalls: 0,
      actualPaidCalls: 0,
      calls: Array.from({ length: calls }, (_, index) => ({
        callIndex: index + 1,
        operation: 'illustration' as const,
        provider,
        promptVersion: 'page-v1',
        promptHash: 'a'.repeat(64),
        attempt: 1,
        durationMs: 5,
        status: 'success' as const,
      })),
    },
  };
}

function makeEdition(
  overrides: Partial<PublishedEditionDiagnostics> = {},
): PublishedEditionDiagnostics {
  return {
    edition: 'run-a:1',
    sourceGenerationRun: {
      availability: 'recorded',
      runId: 'run-a',
      fencingVersion: 1,
      kind: 'initial',
      status: 'completed',
      timestamps: {
        ...RUN_TIMESTAMPS,
        startedAt: '2026-01-01T00:00:01.000Z',
        completedAt: '2026-01-01T00:01:06.000Z',
      },
      runWallClockDurationMs: 65_000,
    },
    revisedAfterGeneration: false,
    pageCount: 4,
    generationRecord: { resume: null, imageFailures: [] },
    characterPersonalization: {
      hasReferencePhoto: false,
      characterProfileCreated: false,
      characterSheetGenerated: false,
      pagePromptsIncludeConsistencyData: false,
      characterReferenceAvailable: false,
      characterReferenceUsedForImages: false,
      imageGenerationMode: 'text-to-image',
    },
    baseGenerationUsage: mockLedger('mock', 6),
    ...overrides,
  };
}

const DEFAULT_DIAGNOSTICS = makeDiagnostics();
const DEFAULT_PROGRESS: GenerationProgressDto = { status: 'running', step: null };

// The book detail page now issues an automatic GET .../generation-diagnostics
// call alongside every book fetch/poll. Routing fetch responses by URL (instead
// of vitest's plain call-order `mockResolvedValueOnce` queue) keeps that call
// from silently stealing a response meant for a `/books/:id` request, without
// requiring every existing test below to be rewritten: those tests keep calling
// `vi.mocked(fetch).mockResolvedValueOnce(...)`, which this routes into the
// book-only queue. Tests that care about diagnostics content use
// `queueDiagnostics(...)` explicitly; otherwise a safe default is served.
interface RoutedFetchMock {
  (input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  mock: { calls: unknown[][] };
  mockResolvedValueOnce: (value: Response) => RoutedFetchMock;
  mockResolvedValue: (value: Response) => RoutedFetchMock;
}

function createRoutedFetchMock(): {
  fetchFn: RoutedFetchMock;
  queueDiagnostics: (response: Response) => void;
  queueProgress: (response: Response) => void;
} {
  const bookQueue: Response[] = [];
  let bookDefault: Response | undefined;
  const diagnosticsQueue: Response[] = [];
  const progressQueue: Response[] = [];
  const calls: unknown[][] = [];

  const fetchFn = ((input: RequestInfo | URL, init?: RequestInit) => {
    calls.push([input, init]);
    const url = String(input);
    if (url.includes('/generation-diagnostics')) {
      const next = diagnosticsQueue.shift();
      return Promise.resolve(next ?? mockOk(DEFAULT_DIAGNOSTICS));
    }
    if (url.includes('/generation-progress')) {
      const next = progressQueue.shift();
      return Promise.resolve(next ?? mockOk(DEFAULT_PROGRESS));
    }
    if (url.includes('/images/')) {
      return Promise.resolve(mockImageBlob());
    }
    const next = bookQueue.shift() ?? bookDefault;
    if (!next) {
      return Promise.reject(new Error(`Unexpected fetch call with no queued response: ${url}`));
    }
    return Promise.resolve(next);
  }) as RoutedFetchMock;

  fetchFn.mock = { calls };
  fetchFn.mockResolvedValueOnce = (value: Response) => {
    bookQueue.push(value);
    return fetchFn;
  };
  fetchFn.mockResolvedValue = (value: Response) => {
    bookDefault = value;
    return fetchFn;
  };

  return {
    fetchFn,
    queueDiagnostics: (response: Response) => diagnosticsQueue.push(response),
    queueProgress: (response: Response) => progressQueue.push(response),
  };
}

// Which kind of request a recorded fetch was. Polling is only the generation
// progress and book reads; diagnostics and image reads are separate effects of
// rendering and are allowed to happen after a terminal status is on screen.
type RequestKind = 'book' | 'progress' | 'diagnostics' | 'image' | 'cancel' | 'other';

function requestKind(input: unknown): RequestKind {
  const url = String(input);
  if (url.includes('/generation-progress')) return 'progress';
  if (url.includes('/generation-diagnostics')) return 'diagnostics';
  if (url.includes('/images/')) return 'image';
  if (/\/books\/book-1\/cancel(\?.*)?$/.test(url)) return 'cancel';
  if (/\/books\/book-1(\?.*)?$/.test(url)) return 'book';
  return 'other';
}

function requestCount(kind: RequestKind): number {
  return vi.mocked(fetch).mock.calls.filter(([input]) => requestKind(input) === kind).length;
}

const POLL_INTERVAL_MS = 2500;

// Runs `body` with the hook's own setTimeout chain under test control. The
// fake clock is installed before the page renders, so every poll the hook
// schedules is a fake timer that fires only when advanced. testing-library's
// waitFor/findBy drain through the global setTimeout and would hang here, so
// `body` flushes with settle() and asserts synchronously.
async function withControlledPollTimers(body: () => Promise<void>): Promise<void> {
  vi.useRealTimers();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    await body();
  } finally {
    vi.useRealTimers();
  }
}

// Fires every timer that is due now and lets the promise chains they start
// (mocked fetch, json, state updates) settle inside one act.
async function settle(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

// Once a terminal state is on screen: fire the recovery events a returning tab
// or reconnect would, and let `intervals` whole polling intervals elapse.
async function recoverAndElapse(intervals: number): Promise<void> {
  for (let i = 0; i < intervals; i += 1) {
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    });
  }
}

// What "still polling" means: progress reads, and book reads beyond the ones
// the scenario legitimately caused. Diagnostics and image reads are not polling.
function expectPollingRequests(expected: { progress: number; book: number }): void {
  expect({ progress: requestCount('progress'), book: requestCount('book') }).toEqual(expected);
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('BookDetailPage', () => {
  const pushMock = vi.fn();
  let fetchMock: ReturnType<typeof createRoutedFetchMock>;

  function queueDiagnostics(response: Response) {
    fetchMock.queueDiagnostics(response);
  }

  function queueProgress(response: Response) {
    fetchMock.queueProgress(response);
  }

  // Holds the nth diagnostics request back from the routed fetch mock: it is
  // neither recorded nor answered until released, i.e. a legitimate request
  // that is issued late. Callers release it in a `finally`.
  function holdDiagnosticsRequest(nth: number): { release: () => void } {
    const routedFetch = fetchMock.fetchFn;
    let release: () => void = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let seen = 0;
    vi.stubGlobal(
      'fetch',
      Object.assign(
        (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
          if (requestKind(input) === 'diagnostics') {
            seen += 1;
            if (seen === nth) return released.then(() => routedFetch(input, init));
          }
          return routedFetch(input, init);
        },
        { mock: routedFetch.mock },
      ),
    );
    return { release };
  }

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_ENABLE_DEVELOPER_DIAGNOSTICS', 'true');
    vi.stubEnv('NEXT_PUBLIC_PRODUCT_MODE', 'demo');
    vi.mocked(useParams).mockReturnValue({ id: 'book-1' });
    vi.mocked(useRouter).mockReturnValue({ push: pushMock } as unknown as ReturnType<
      typeof useRouter
    >);
    fetchMock = createRoutedFetchMock();
    vi.stubGlobal('fetch', fetchMock.fetchFn);
    pushMock.mockReset();
    global.URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    global.URL.revokeObjectURL = vi.fn();
    vi.mocked(childProfilesApi.list).mockResolvedValue({
      items: [],
      page: 1,
      limit: 20,
      total: 0,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  // ── Loading state ──────────────────────────────────────────────────────────

  it('shows a loading skeleton while the book is being fetched', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(MOCK_BOOK));
    render(<BookDetailPage />);
    expect(screen.getByRole('status', { name: /loading book/i })).toBeDefined();
    // Let the pending fetch settle under act() before the test ends.
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: "Emma's Story" })).toBeDefined(),
    );
  });

  // ── Successful render ──────────────────────────────────────────────────────

  it('renders book details after a successful fetch', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(MOCK_BOOK));
    render(<BookDetailPage />);
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: "Emma's Story" })).toBeDefined();
      expect(screen.getByText('Emma, age 5')).toBeDefined();
      expect(screen.getByText('Friendship')).toBeDefined();
    });
  });

  it('explicitly reapplies a selected profile when saving an edited book', async () => {
    const user = userEvent.setup();
    const profile = {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Saved Mila',
      age: 7,
      createdAt: '2026-08-01T00:00:00.000Z',
      updatedAt: '2026-08-01T00:00:00.000Z',
    };
    vi.mocked(childProfilesApi.list).mockResolvedValue({
      items: [profile],
      page: 1,
      limit: 20,
      total: 1,
    });
    vi.mocked(fetch)
      .mockResolvedValueOnce(mockOk(MOCK_BOOK))
      .mockResolvedValueOnce(
        mockOk({
          ...MOCK_BOOK,
          childProfileId: profile.id,
          childName: profile.name,
          childAge: profile.age,
        }),
      );

    render(<BookDetailPage />);
    await screen.findByRole('heading', { level: 1, name: "Emma's Story" });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.selectOptions(await screen.findByLabelText('Saved child profile'), profile.id);
    expect(screen.getByLabelText(/Child's name/)).toHaveValue(profile.name);
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(screen.getByText(`${profile.name}, age ${profile.age}`)).toBeDefined(),
    );
    const patchCall = fetchMock.fetchFn.mock.calls.find(
      ([input, init]) =>
        String(input).endsWith('/books/book-1') &&
        (init as RequestInit | undefined)?.method === 'PATCH',
    ) as [string, RequestInit] | undefined;
    expect(patchCall).toBeDefined();
    expect(JSON.parse(patchCall?.[1].body as string)).toMatchObject({
      childProfileId: profile.id,
      childName: profile.name,
      childAge: profile.age,
    });
  });

  // ── pageCount / educationalMessage display ────────────────────────────────

  it('shows page count when pageCount is present on the book', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(mockOk({ ...MOCK_BOOK, pageCount: 8 }));
    render(<BookDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('Page count')).toBeDefined();
      expect(screen.getByText('8')).toBeDefined();
    });
  });

  it('does not show page count when pageCount is null', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(mockOk({ ...MOCK_BOOK, pageCount: null }));
    render(<BookDetailPage />);
    await waitFor(() => screen.getByRole('heading', { level: 1, name: "Emma's Story" }));
    expect(screen.queryByText('Page count')).toBeNull();
  });

  it('shows educational message when present and non-empty on the book', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      mockOk({ ...MOCK_BOOK, educationalMessage: 'Sharing makes everyone happier.' }),
    );
    render(<BookDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('Educational message')).toBeDefined();
      expect(screen.getByText('Sharing makes everyone happier.')).toBeDefined();
    });
  });

  it('does not show educational message when it is null or empty', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(mockOk({ ...MOCK_BOOK, educationalMessage: '   ' }));
    render(<BookDetailPage />);
    await waitFor(() => screen.getByRole('heading', { level: 1, name: "Emma's Story" }));
    expect(screen.queryByText('Educational message')).toBeNull();
  });

  // ── Error / not found states ───────────────────────────────────────────────

  it('renders an error banner when the API returns a server error', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(mockError(500, 'Internal server error'));
    render(<BookDetailPage />);
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Internal server error');
    });
  });

  it('renders a not-found state when the API returns 404', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(mockError(404, 'Book not found'));
    render(<BookDetailPage />);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /book not found/i })).toBeDefined();
    });
  });

  it('retries the fetch when Retry is clicked after a load error', async () => {
    const user = userEvent.setup();
    vi.mocked(fetch)
      .mockResolvedValueOnce(mockError(500, 'Internal server error'))
      .mockResolvedValueOnce(mockOk(MOCK_BOOK));

    render(<BookDetailPage />);
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Internal server error');
    });

    await user.click(screen.getByRole('button', { name: /retry/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: "Emma's Story" })).toBeDefined();
    });
  });

  // ── Edit mode ─────────────────────────────────────────────────────────────

  it('shows validation error when saving with an empty child name', async () => {
    const user = userEvent.setup();
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(MOCK_BOOK));
    render(<BookDetailPage />);

    await waitFor(() => screen.getByRole('heading', { level: 1, name: "Emma's Story" }));
    await user.click(screen.getByRole('button', { name: /^edit$/i }));

    const nameInput = screen.getByPlaceholderText(/e\.g\. emma/i);
    await user.clear(nameInput);
    await user.click(screen.getByRole('button', { name: /^save$/i }));

    expect(screen.getByRole('alert').textContent).toContain('required');
  });

  // ── Successful PATCH save ──────────────────────────────────────────────────

  it('saves edits and returns to view mode on successful PATCH', async () => {
    const user = userEvent.setup();
    const updated = { ...MOCK_BOOK, theme: 'Adventure' };
    vi.mocked(fetch)
      .mockResolvedValueOnce(mockOk(MOCK_BOOK)) // initial GET
      .mockResolvedValueOnce(mockOk(updated)); // PATCH

    render(<BookDetailPage />);
    await waitFor(() => screen.getByRole('heading', { level: 1, name: "Emma's Story" }));

    await user.click(screen.getByRole('button', { name: /^edit$/i }));

    const themeInput = screen.getByPlaceholderText(/friendship/i);
    await user.clear(themeInput);
    await user.type(themeInput, 'Adventure');

    await user.click(screen.getByRole('button', { name: /^save$/i }));

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: /edit book/i })).toBeNull();
      expect(screen.getByText('Adventure')).toBeDefined();
    });
  });

  it('pre-fills the title field from the book and includes it in the PATCH payload', async () => {
    const user = userEvent.setup();
    const updated = { ...MOCK_BOOK, title: "Emma's New Title" };
    vi.mocked(fetch)
      .mockResolvedValueOnce(mockOk(MOCK_BOOK))
      .mockResolvedValueOnce(mockOk(updated));

    render(<BookDetailPage />);
    await waitFor(() => screen.getByRole('heading', { level: 1, name: "Emma's Story" }));
    await user.click(screen.getByRole('button', { name: /^edit$/i }));

    const titleInput = screen.getByDisplayValue("Emma's Story");
    await user.clear(titleInput);
    await user.type(titleInput, "Emma's New Title");
    await user.click(screen.getByRole('button', { name: /^save$/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: "Emma's New Title" })).toBeDefined();
    });

    const patchCall = fetchMock.fetchFn.mock.calls.find(
      ([, init]) => (init as RequestInit | undefined)?.method === 'PATCH',
    );
    expect(patchCall).toBeDefined();
    const [, init] = patchCall as [unknown, RequestInit];
    expect(JSON.parse(init.body as string)).toMatchObject({ title: "Emma's New Title" });
  });

  it('pre-fills pageCount and educationalMessage from the book and includes them in the PATCH payload', async () => {
    const user = userEvent.setup();
    const bookWithMessage: BookDto = {
      ...MOCK_BOOK,
      educationalMessage: 'Sharing is caring.',
      pageCount: 8,
    };
    vi.mocked(fetch)
      .mockResolvedValueOnce(mockOk(bookWithMessage))
      .mockResolvedValueOnce(mockOk(bookWithMessage));

    render(<BookDetailPage />);
    await waitFor(() => screen.getByRole('heading', { level: 1, name: "Emma's Story" }));
    await user.click(screen.getByRole('button', { name: /^edit$/i }));

    expect(screen.getByDisplayValue('Sharing is caring.')).toBeDefined();
    const pageCountSelect = screen.getByLabelText(/number of pages/i) as HTMLSelectElement;
    expect(pageCountSelect.value).toBe('8');

    await user.click(screen.getByRole('button', { name: /^save$/i }));

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: /edit book/i })).toBeNull();
    });

    const patchCall = fetchMock.fetchFn.mock.calls.find(
      ([, init]) => (init as RequestInit | undefined)?.method === 'PATCH',
    );
    expect(patchCall).toBeDefined();
    const [, init] = patchCall as [unknown, RequestInit];
    expect(JSON.parse(init.body as string)).toMatchObject({
      pageCount: 8,
      educationalMessage: 'Sharing is caring.',
    });
  });

  it('omits educationalMessage from the PATCH payload when left blank', async () => {
    const user = userEvent.setup();
    vi.mocked(fetch)
      .mockResolvedValueOnce(mockOk(MOCK_BOOK))
      .mockResolvedValueOnce(mockOk(MOCK_BOOK));

    render(<BookDetailPage />);
    await waitFor(() => screen.getByRole('heading', { level: 1, name: "Emma's Story" }));
    await user.click(screen.getByRole('button', { name: /^edit$/i }));
    await user.click(screen.getByRole('button', { name: /^save$/i }));

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: /edit book/i })).toBeNull();
    });

    const patchCall = fetchMock.fetchFn.mock.calls.find(
      ([, init]) => (init as RequestInit | undefined)?.method === 'PATCH',
    );
    expect(patchCall).toBeDefined();
    const [, init] = patchCall as [unknown, RequestInit];
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(body.educationalMessage).toBeUndefined();
    expect(body.pageCount).toBe(6);
  });

  it('shows a validation error when saving with an empty title', async () => {
    const user = userEvent.setup();
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(MOCK_BOOK));
    render(<BookDetailPage />);

    await waitFor(() => screen.getByRole('heading', { level: 1, name: "Emma's Story" }));
    await user.click(screen.getByRole('button', { name: /^edit$/i }));

    const titleInput = screen.getByDisplayValue("Emma's Story");
    await user.clear(titleInput);
    await user.click(screen.getByRole('button', { name: /^save$/i }));

    expect(screen.getByRole('alert').textContent).toContain('Title is required');
  });

  // ── Delete ────────────────────────────────────────────────────────────────

  it('requests permanent deletion and redirects to /dashboard, where progress is tracked', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
    vi.mocked(fetch)
      .mockResolvedValueOnce(mockOk(MOCK_BOOK))
      .mockResolvedValueOnce(
        mockOk(
          {
            id: 'req-1',
            bookId: MOCK_BOOK.id,
            status: 'requested',
            attemptCount: 0,
            deletedArtifactCount: 0,
            remainingArtifactCount: 0,
            lastErrorCode: null,
            requestedAt: '2026-07-31T00:00:00.000Z',
            completedAt: null,
          },
          202,
        ),
      );

    render(<BookDetailPage />);
    await waitFor(() => screen.getByRole('heading', { level: 1, name: "Emma's Story" }));

    await user.click(screen.getByRole('button', { name: /^delete$/i }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/dashboard');
    });
    const [url, init] = vi.mocked(fetch).mock.calls[1] as [string, RequestInit];
    expect(url.endsWith(`/books/${MOCK_BOOK.id}/hard-delete`)).toBe(true);
    expect(init.method).toBe('POST');
  });

  it('stays on the page and reports the error when the deletion request is rejected', async () => {
    const user = userEvent.setup();
    const alertSpy = vi.fn();
    vi.stubGlobal('alert', alertSpy);
    vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
    vi.mocked(fetch)
      .mockResolvedValueOnce(mockOk(MOCK_BOOK))
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        json: async () => ({ message: 'Too many deletion requests' }),
      } as unknown as Response);

    render(<BookDetailPage />);
    await waitFor(() => screen.getByRole('heading', { level: 1, name: "Emma's Story" }));
    await user.click(screen.getByRole('button', { name: /^delete$/i }));

    await waitFor(() => expect(alertSpy).toHaveBeenCalledWith('Too many deletion requests'));
    expect(pushMock).not.toHaveBeenCalled();
  });

  // ── Generate Story ────────────────────────────────────────────────────────

  it('renders the Generate Story button for a complete draft book', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(MOCK_BOOK));
    render(<BookDetailPage />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /generate story/i })).toBeDefined();
    });
  });

  it('disables Generate Story and shows a warning when required fields are missing', async () => {
    const incomplete = { ...MOCK_BOOK, childName: null };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(incomplete));
    render(<BookDetailPage />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /generate story/i })).toBeDisabled();
      expect(screen.getByText(/complete all fields to generate/i)).toBeDefined();
    });
  });

  it('updates book status badge to preview_ready after successful generation', async () => {
    const user = userEvent.setup();
    const generated = {
      ...MOCK_BOOK,
      status: BookStatus.PreviewReady,
      bookPreview: makeBookPreview(),
    };
    vi.mocked(fetch)
      .mockResolvedValueOnce(mockOk(MOCK_BOOK))
      .mockResolvedValueOnce(mockOk({ book: generated }));

    render(<BookDetailPage />);
    await waitFor(() => screen.getByRole('button', { name: /generate story/i }));
    await user.click(screen.getByRole('button', { name: /generate story/i }));

    await waitFor(() => {
      expect(screen.getByText('preview_ready')).toBeDefined();
    });
  });

  it('shows an error alert when generation fails', async () => {
    const user = userEvent.setup();
    vi.mocked(fetch)
      .mockResolvedValueOnce(mockOk(MOCK_BOOK))
      .mockResolvedValueOnce(mockError(400, 'Missing required draft fields: language'));

    render(<BookDetailPage />);
    await waitFor(() => screen.getByRole('button', { name: /generate story/i }));
    await user.click(screen.getByRole('button', { name: /generate story/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Missing required draft fields');
    });
  });

  it('shows an actionable buy-credits link when generation fails with INSUFFICIENT_CREDITS', async () => {
    const user = userEvent.setup();
    vi.mocked(fetch)
      .mockResolvedValueOnce(mockOk(MOCK_BOOK))
      .mockResolvedValueOnce(
        mockErrorWithCode(402, 'Insufficient credits', 'INSUFFICIENT_CREDITS'),
      );

    render(<BookDetailPage />);
    await waitFor(() => screen.getByRole('button', { name: /generate story/i }));
    await user.click(screen.getByRole('button', { name: /generate story/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/enough credits/i);
    });
    const link = within(screen.getByRole('alert')).getByRole('link', { name: /buy more credits/i });
    expect(link).toHaveProperty('href', expect.stringContaining('/dashboard/credits'));
  });

  // ── Story plan section ────────────────────────────────────────────────────

  it('renders the story plan section when storyPlan is present in the response', async () => {
    const user = userEvent.setup();
    const storyPlan = {
      title: "Emma's Friendship Adventure",
      theme: 'Friendship',
      educationalMessage: 'Through friendship, we learn kindness.',
      openingHook: 'One sunny morning…',
      resolution: 'Emma returned home with joy.',
      chapters: [
        {
          chapterNumber: 1,
          title: 'A Magical Discovery',
          summary: 'Emma finds something unexpected.',
          setting: 'Garden',
          emotionalArc: 'curiosity',
          keyEvents: [],
          illustrableScenes: [],
        },
      ],
    };
    const generated = { ...MOCK_BOOK, status: BookStatus.StoryPlan, storyPlan };
    vi.mocked(fetch)
      .mockResolvedValueOnce(mockOk(MOCK_BOOK))
      .mockResolvedValueOnce(mockOk({ book: generated }));

    render(<BookDetailPage />);
    await waitFor(() => screen.getByRole('button', { name: /generate story/i }));
    await user.click(screen.getByRole('button', { name: /generate story/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /story plan is ready/i })).toBeDefined();
      expect(screen.getByText("Emma's Friendship Adventure")).toBeDefined();
      expect(screen.getByText('Through friendship, we learn kindness.')).toBeDefined();
      expect(screen.getByText('A Magical Discovery')).toBeDefined();
    });
  });

  it('renders a story plan section when book loads with storyPlan already set', async () => {
    const storyPlan = {
      title: "Emma's Courage Adventure",
      theme: 'Courage',
      educationalMessage: 'Courage helps us grow.',
      openingHook: 'One day…',
      resolution: 'Emma was proud.',
      chapters: [
        {
          chapterNumber: 1,
          title: 'The Big Step',
          summary: 'Emma takes her first brave step.',
          setting: 'School',
          emotionalArc: 'nervousness to pride',
          keyEvents: [],
          illustrableScenes: [],
        },
      ],
    };
    const bookWithPlan = { ...MOCK_BOOK, status: BookStatus.StoryPlan, storyPlan };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(bookWithPlan));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /story plan is ready/i })).toBeDefined();
      expect(screen.getByText('The Big Step')).toBeDefined();
    });
  });

  // ── Page plan section ─────────────────────────────────────────────────────

  it('renders the page plan section when storyPlan.pages is present in the generation response', async () => {
    const user = userEvent.setup();
    const pages: PagePlan[] = [
      {
        pageNumber: 1,
        chapterIndex: 0,
        title: 'A Magical Discovery — Part 1',
        sceneDescription: 'Emma discovering a glowing light in the garden',
        narration: 'It all began with a glowing light.',
        illustrationPrompt: "Children's book illustration: Emma discovering a glowing light",
        learningGoal: 'Through friendship, we learn kindness.',
      },
    ];
    const storyPlan = {
      title: "Emma's Friendship Adventure",
      theme: 'Friendship',
      educationalMessage: 'Through friendship, we learn kindness.',
      openingHook: 'One sunny morning…',
      resolution: 'Emma returned home with joy.',
      chapters: [
        {
          chapterNumber: 1,
          title: 'A Magical Discovery',
          summary: 'Emma finds something unexpected.',
          setting: 'Garden',
          emotionalArc: 'curiosity',
          keyEvents: [],
          illustrableScenes: [],
        },
      ],
      pages,
    };
    const generated = { ...MOCK_BOOK, status: BookStatus.PagePlan, storyPlan };
    vi.mocked(fetch)
      .mockResolvedValueOnce(mockOk(MOCK_BOOK))
      .mockResolvedValueOnce(mockOk({ book: generated }));

    render(<BookDetailPage />);
    await waitFor(() => screen.getByRole('button', { name: /generate story/i }));
    await user.click(screen.getByRole('button', { name: /generate story/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /page plan is ready/i })).toBeDefined();
      expect(screen.getByText('A Magical Discovery — Part 1')).toBeDefined();
      expect(screen.getByText('Emma discovering a glowing light in the garden')).toBeDefined();
    });
  });

  it('renders the page plan section when book loads with storyPlan.pages already set', async () => {
    const pages: PagePlan[] = [
      {
        pageNumber: 1,
        chapterIndex: 0,
        title: 'The Big Step — Part 1',
        sceneDescription: 'Emma taking her first brave step at school',
        narration: 'It all began with courage.',
        illustrationPrompt: "Children's book illustration: Emma at school",
        learningGoal: 'Courage helps us grow.',
      },
      {
        pageNumber: 2,
        chapterIndex: 0,
        title: 'The Big Step — Part 2',
        sceneDescription: 'Emma smiling with new friends',
        narration: 'The story continued as pride filled the air.',
        illustrationPrompt: "Children's book illustration: Emma with friends",
        learningGoal: 'Courage helps us grow.',
      },
    ];
    const storyPlan = {
      title: "Emma's Courage Adventure",
      theme: 'Courage',
      educationalMessage: 'Courage helps us grow.',
      openingHook: 'One day…',
      resolution: 'Emma was proud.',
      chapters: [
        {
          chapterNumber: 1,
          title: 'The Big Step',
          summary: 'Emma takes her first brave step.',
          setting: 'School',
          emotionalArc: 'nervousness to pride',
          keyEvents: [],
          illustrableScenes: [],
        },
      ],
      pages,
    };
    const bookWithPagePlan = { ...MOCK_BOOK, status: BookStatus.PagePlan, storyPlan };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(bookWithPagePlan));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /page plan is ready/i })).toBeDefined();
      expect(screen.getByText('The Big Step — Part 1')).toBeDefined();
      expect(screen.getByText('The Big Step — Part 2')).toBeDefined();
    });
  });

  // ── Story draft section ───────────────────────────────────────────────────

  it('renders the story draft section when pages include storyText in the generation response', async () => {
    const user = userEvent.setup();
    const pages: PagePlan[] = [
      {
        pageNumber: 1,
        chapterIndex: 0,
        title: 'A Magical Discovery — Part 1',
        sceneDescription: 'Emma discovering a glowing light in the garden',
        narration: 'It all began with a glowing light.',
        illustrationPrompt: "Children's book illustration: Emma discovering a glowing light",
        learningGoal: 'Through friendship, we learn kindness.',
        storyText:
          'One sunny morning, Emma discovered something magical. It all began with a glowing light. Emma knew deep down: Through friendship, we learn kindness.',
      },
    ];
    const storyPlan = {
      title: "Emma's Friendship Adventure",
      theme: 'Friendship',
      educationalMessage: 'Through friendship, we learn kindness.',
      openingHook: 'One sunny morning…',
      resolution: 'Emma returned home with joy.',
      chapters: [
        {
          chapterNumber: 1,
          title: 'A Magical Discovery',
          summary: 'Emma finds something unexpected.',
          setting: 'Garden',
          emotionalArc: 'curiosity',
          keyEvents: [],
          illustrableScenes: [],
        },
      ],
      pages,
    };
    const generated = { ...MOCK_BOOK, status: BookStatus.StoryDraft, storyPlan };
    vi.mocked(fetch)
      .mockResolvedValueOnce(mockOk(MOCK_BOOK))
      .mockResolvedValueOnce(mockOk({ book: generated }));

    render(<BookDetailPage />);
    await waitFor(() => screen.getByRole('button', { name: /generate story/i }));
    await user.click(screen.getByRole('button', { name: /generate story/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /story draft is ready/i })).toBeDefined();
      expect(
        screen.getByText(/one sunny morning, emma discovered something magical/i),
      ).toBeDefined();
    });
  });

  it('renders the story draft section when book loads with storyText already on pages', async () => {
    const pages: PagePlan[] = [
      {
        pageNumber: 1,
        chapterIndex: 0,
        title: 'The Big Step — Part 1',
        sceneDescription: 'Emma taking her first brave step at school',
        narration: 'It all began with courage.',
        illustrationPrompt: "Children's book illustration: Emma at school",
        learningGoal: 'Courage helps us grow.',
        storyText:
          'One sunny morning, Emma took her first brave step. It all began with courage. Emma knew deep down: Courage helps us grow.',
      },
      {
        pageNumber: 2,
        chapterIndex: 0,
        title: 'The Big Step — Part 2',
        sceneDescription: 'Emma smiling with new friends',
        narration: 'The story continued as pride filled the air.',
        illustrationPrompt: "Children's book illustration: Emma with friends",
        learningGoal: 'Courage helps us grow.',
        storyText:
          'Emma thought about courage and took another brave step. The story continued as pride filled the air. Emma knew deep down: Courage helps us grow.',
      },
    ];
    const storyPlan = {
      title: "Emma's Courage Adventure",
      theme: 'Courage',
      educationalMessage: 'Courage helps us grow.',
      openingHook: 'One day…',
      resolution: 'Emma was proud.',
      chapters: [
        {
          chapterNumber: 1,
          title: 'The Big Step',
          summary: 'Emma takes her first brave step.',
          setting: 'School',
          emotionalArc: 'nervousness to pride',
          keyEvents: [],
          illustrableScenes: [],
        },
      ],
      pages,
    };
    const bookWithDraft = { ...MOCK_BOOK, status: BookStatus.StoryDraft, storyPlan };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(bookWithDraft));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /story draft is ready/i })).toBeDefined();
      expect(screen.getByText(/one sunny morning, emma took her first brave step/i)).toBeDefined();
      expect(screen.getByText(/emma thought about courage/i)).toBeDefined();
    });
  });

  it('renders story_draft status badge correctly', async () => {
    const storyDraftBook = { ...MOCK_BOOK, status: BookStatus.StoryDraft };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(storyDraftBook));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('story_draft')).toBeDefined();
    });
  });

  it('hides Edit and Delete buttons when status is story_draft', async () => {
    const storyDraftBook = { ...MOCK_BOOK, status: BookStatus.StoryDraft };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(storyDraftBook));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('story_draft')).toBeDefined();
    });

    expect(screen.queryByRole('button', { name: /^edit$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^delete$/i })).toBeNull();
  });

  it('does not infer a writing stage from the legacy story_draft Book status', async () => {
    const storyDraftBook = { ...MOCK_BOOK, status: BookStatus.StoryDraft };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(storyDraftBook));
    queueProgress(mockOk({ status: 'running', step: AgentStep.StoryPlan }));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByText(/writing your story/i)).toBeDefined();
    });
  });

  // ── Illustration plan section ─────────────────────────────────────────────

  it('renders the illustration plan section when pages include illustration in the generation response', async () => {
    const user = userEvent.setup();
    const illustration: IllustrationPlan = {
      prompt:
        "A child with wavy brown hair, Emma discovering a glowing light. Children's book illustration.",
      negativePrompt: 'blurry, distorted face, extra limbs, scary, violent, text, watermark',
      style: 'warm children book illustration, soft colors, friendly character design',
      aspectRatio: '4:3',
      characters: ['Emma'],
      setting: 'Emma discovering a glowing light in the garden',
      mood: 'curiosity to excitement, child-friendly',
      consistencyNotes: 'Keep Emma visually consistent throughout.',
    };
    const pages: PagePlan[] = [
      {
        pageNumber: 1,
        chapterIndex: 0,
        title: 'A Magical Discovery — Part 1',
        sceneDescription: 'Emma discovering a glowing light in the garden',
        narration: 'It all began with a glowing light.',
        illustrationPrompt: "Children's book illustration: Emma discovering a glowing light",
        learningGoal: 'Through friendship, we learn kindness.',
        storyText: 'One sunny morning, Emma discovered something magical.',
        illustration,
      },
    ];
    const storyPlan = {
      title: "Emma's Friendship Adventure",
      theme: 'Friendship',
      educationalMessage: 'Through friendship, we learn kindness.',
      openingHook: 'One sunny morning…',
      resolution: 'Emma returned home with joy.',
      chapters: [
        {
          chapterNumber: 1,
          title: 'A Magical Discovery',
          summary: 'Emma finds something unexpected.',
          setting: 'Garden',
          emotionalArc: 'curiosity to excitement',
          keyEvents: [],
          illustrableScenes: [],
        },
      ],
      pages,
    };
    const generated = { ...MOCK_BOOK, status: BookStatus.IllustPlan, storyPlan };
    vi.mocked(fetch)
      .mockResolvedValueOnce(mockOk(MOCK_BOOK))
      .mockResolvedValueOnce(mockOk({ book: generated }));

    render(<BookDetailPage />);
    await waitFor(() => screen.getByRole('button', { name: /generate story/i }));
    await user.click(screen.getByRole('button', { name: /generate story/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /illustration plan is ready/i })).toBeDefined();
      expect(screen.getByText(/warm children book illustration/i)).toBeDefined();
      expect(screen.getByText(/blurry, distorted face/i)).toBeDefined();
    });
  });

  it('renders the illustration plan section when book loads with illustration already on pages', async () => {
    const illustration: IllustrationPlan = {
      prompt:
        "A child with wavy brown hair, Emma taking her first brave step. Children's book illustration.",
      negativePrompt: 'blurry, distorted face, extra limbs, scary, violent, text, watermark',
      style: 'warm children book illustration, soft colors, friendly character design',
      aspectRatio: '4:3',
      characters: ['Emma'],
      setting: 'Emma taking her first brave step at school',
      mood: 'nervousness to pride, child-friendly',
      consistencyNotes: 'Keep Emma visually consistent throughout.',
    };
    const pages: PagePlan[] = [
      {
        pageNumber: 1,
        chapterIndex: 0,
        title: 'The Big Step — Part 1',
        sceneDescription: 'Emma taking her first brave step at school',
        narration: 'It all began with courage.',
        illustrationPrompt: "Children's book illustration: Emma at school",
        learningGoal: 'Courage helps us grow.',
        storyText: 'One sunny morning, Emma took her first brave step.',
        illustration,
      },
    ];
    const storyPlan = {
      title: "Emma's Courage Adventure",
      theme: 'Courage',
      educationalMessage: 'Courage helps us grow.',
      openingHook: 'One day…',
      resolution: 'Emma was proud.',
      chapters: [
        {
          chapterNumber: 1,
          title: 'The Big Step',
          summary: 'Emma takes her first brave step.',
          setting: 'School',
          emotionalArc: 'nervousness to pride',
          keyEvents: [],
          illustrableScenes: [],
        },
      ],
      pages,
    };
    const bookWithIllust = { ...MOCK_BOOK, status: BookStatus.IllustPlan, storyPlan };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(bookWithIllust));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /illustration plan is ready/i })).toBeDefined();
      expect(screen.getByText(/nervousness to pride, child-friendly/i)).toBeDefined();
      expect(screen.getByText(/keep emma visually consistent/i)).toBeDefined();
    });
  });

  it('renders illustration_plan status badge correctly', async () => {
    const illustPlanBook = { ...MOCK_BOOK, status: BookStatus.IllustPlan };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(illustPlanBook));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('illust_plan')).toBeDefined();
    });
  });

  it('hides Edit and Delete buttons when status is illust_plan', async () => {
    const illustPlanBook = { ...MOCK_BOOK, status: BookStatus.IllustPlan };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(illustPlanBook));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('illust_plan')).toBeDefined();
    });

    expect(screen.queryByRole('button', { name: /^edit$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^delete$/i })).toBeNull();
  });

  it('shows the durable image stage for a legacy illust_plan Book status', async () => {
    const illustPlanBook = { ...MOCK_BOOK, status: BookStatus.IllustPlan };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(illustPlanBook));
    queueProgress(mockOk({ status: 'running', step: AgentStep.ImageGen }));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByText(/creating illustrations/i)).toBeDefined();
    });
  });

  // ── Book preview section ──────────────────────────────────────────────────

  it('renders the book preview section after generation returns bookPreview', async () => {
    const user = userEvent.setup();
    const bookPreview = makeBookPreview();
    const generated = {
      ...MOCK_BOOK,
      status: BookStatus.PreviewReady,
      bookPreview,
    };
    vi.mocked(fetch)
      .mockResolvedValueOnce(mockOk(MOCK_BOOK))
      .mockResolvedValueOnce(mockOk({ book: generated }));

    render(<BookDetailPage />);
    await waitFor(() => screen.getByRole('button', { name: /generate story/i }));
    await user.click(screen.getByRole('button', { name: /generate story/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /generated story preview/i })).toBeDefined();
      expect(screen.getByText("Emma's Friendship Adventure")).toBeDefined();
      expect(screen.getByText(/A friendship story for Emma/i)).toBeDefined();
    });
  });

  it('renders the book preview section when book loads with bookPreview already set', async () => {
    const bookPreview = makeBookPreview();
    const bookWithPreview = {
      ...MOCK_BOOK,
      status: BookStatus.PreviewReady,
      bookPreview,
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(bookWithPreview));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /generated story preview/i })).toBeDefined();
      expect(screen.getByText("Emma's Friendship Adventure")).toBeDefined();
    });
  });

  it('renders preview pages with text and illustration prompt', async () => {
    const bookPreview = makeBookPreview();
    const bookWithPreview = { ...MOCK_BOOK, status: BookStatus.PreviewReady, bookPreview };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(bookWithPreview));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(
        screen.getByText('One sunny morning, Emma discovered something magical.'),
      ).toBeDefined();
      expect(
        screen.getByText(/A child with wavy brown hair, Emma discovering a glowing light/i),
      ).toBeDefined();
    });
  });

  it('renders back cover content in the book preview section', async () => {
    const bookPreview = makeBookPreview();
    const bookWithPreview = { ...MOCK_BOOK, status: BookStatus.PreviewReady, bookPreview };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(bookWithPreview));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByText(/The End! We hope Emma enjoyed this adventure/i)).toBeDefined();
    });
  });

  it('renders metadata in the book preview section', async () => {
    const bookPreview = makeBookPreview();
    const bookWithPreview = { ...MOCK_BOOK, status: BookStatus.PreviewReady, bookPreview };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(bookWithPreview));

    render(<BookDetailPage />);

    await waitFor(() => {
      // language 'en' appears in both the book detail row and the metadata — use getAllByText
      expect(screen.getAllByText('en').length).toBeGreaterThan(0);
      // totalPages renders in the metadata; page badges also render '1' and '2' separately
      expect(screen.getAllByText('2').length).toBeGreaterThan(0);
    });
  });

  it('renders preview_ready status badge correctly', async () => {
    const bookWithPreview = {
      ...MOCK_BOOK,
      status: BookStatus.PreviewReady,
      bookPreview: makeBookPreview(),
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(bookWithPreview));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('preview_ready')).toBeDefined();
    });
  });

  it('shows a fallback message when the generated preview has no pages', async () => {
    const emptyPreview = { ...makeBookPreview(), pages: [] };
    const bookWithEmptyPreview = {
      ...MOCK_BOOK,
      status: BookStatus.PreviewReady,
      bookPreview: emptyPreview,
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(bookWithEmptyPreview));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /generated story preview/i })).toBeDefined();
      expect(screen.getByText(/no pages were generated for this preview yet/i)).toBeDefined();
    });
  });

  it('hides Edit and Delete buttons when status is preview_ready', async () => {
    const bookWithPreview = {
      ...MOCK_BOOK,
      status: BookStatus.PreviewReady,
      bookPreview: makeBookPreview(),
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(bookWithPreview));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('preview_ready')).toBeDefined();
    });

    expect(screen.queryByRole('button', { name: /^edit$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^delete$/i })).toBeNull();
  });

  it('shows the durable layout stage for a legacy preview_ready Book status', async () => {
    const bookWithPreview = {
      ...MOCK_BOOK,
      status: BookStatus.PreviewReady,
      bookPreview: makeBookPreview(),
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(bookWithPreview));
    queueProgress(mockOk({ status: 'running', step: AgentStep.Layout }));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByText(/building your book/i)).toBeDefined();
    });
  });

  // ── Edit/Delete gating ────────────────────────────────────────────────────

  it('hides Edit and Delete buttons when status is not created', async () => {
    const inProgress = { ...MOCK_BOOK, status: BookStatus.StoryPlan };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(inProgress));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('story_plan')).toBeDefined();
    });

    expect(screen.queryByRole('button', { name: /^edit$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^delete$/i })).toBeNull();
  });

  it('shows "Writing your story…" message when status is story_plan', async () => {
    const inProgress = { ...MOCK_BOOK, status: BookStatus.StoryPlan };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(inProgress));
    queueProgress(mockOk({ status: 'running', step: AgentStep.StoryPlan }));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByText(/writing your story/i)).toBeDefined();
    });
  });

  it('shows Edit and Delete buttons for books with created status', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(MOCK_BOOK));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^edit$/i })).toBeDefined();
      expect(screen.getByRole('button', { name: /^delete$/i })).toBeDefined();
    });
  });

  it('shows Edit and Delete buttons for a complete book (edit-then-regenerate flow)', async () => {
    const completeBook: BookDto = {
      ...MOCK_BOOK,
      status: BookStatus.Complete,
      previewPdfUrl: '/files/books/book-1/storybook.pdf',
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(completeBook));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^edit$/i })).toBeDefined();
      expect(screen.getByRole('button', { name: /^delete$/i })).toBeDefined();
    });
  });

  it('shows Edit and Delete buttons for a failed book', async () => {
    const failedBook: BookDto = { ...MOCK_BOOK, status: BookStatus.Failed };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(failedBook));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^edit$/i })).toBeDefined();
      expect(screen.getByRole('button', { name: /^delete$/i })).toBeDefined();
    });
  });

  it('hides Edit and Delete buttons when status is page_plan', async () => {
    const pagePlanBook = { ...MOCK_BOOK, status: BookStatus.PagePlan };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(pagePlanBook));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('page_plan')).toBeDefined();
    });

    expect(screen.queryByRole('button', { name: /^edit$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^delete$/i })).toBeNull();
  });

  it('uses the durable story stage for a legacy page_plan Book status', async () => {
    const pagePlanBook = { ...MOCK_BOOK, status: BookStatus.PagePlan };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(pagePlanBook));
    queueProgress(mockOk({ status: 'running', step: AgentStep.StoryPlan }));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByText(/writing your story/i)).toBeDefined();
    });
  });

  // ── Image generation section ──────────────────────────────────────────────

  it('renders "Images are ready" section when imageGenerationResult is present', async () => {
    const imageGenerationResult = makeImageGenerationResult();
    const bookWithImages = {
      ...MOCK_BOOK,
      status: BookStatus.ImageGen,
      bookPreview: makeBookPreview(),
      imageGenerationResult,
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(bookWithImages));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /images are ready/i })).toBeDefined();
    });
  });

  it('renders the image byte provider label in the image generation section', async () => {
    const imageGenerationResult = makeImageGenerationResult();
    const bookWithImages = {
      ...MOCK_BOOK,
      status: BookStatus.ImageGen,
      bookPreview: makeBookPreview(),
      imageGenerationResult,
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(bookWithImages));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('mock')).toBeDefined();
    });
  });

  it('renders total image count in the image generation section', async () => {
    const imageGenerationResult = makeImageGenerationResult();
    const bookWithImages = {
      ...MOCK_BOOK,
      status: BookStatus.ImageGen,
      bookPreview: makeBookPreview(),
      imageGenerationResult,
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(bookWithImages));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('4')).toBeDefined();
    });
  });

  it('renders Cover entry in the image generation section', async () => {
    const imageGenerationResult = makeImageGenerationResult();
    const bookWithImages = {
      ...MOCK_BOOK,
      status: BookStatus.ImageGen,
      bookPreview: makeBookPreview(),
      imageGenerationResult,
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(bookWithImages));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('Cover')).toBeDefined();
    });
  });

  it('renders page image entries in the image generation section', async () => {
    const imageGenerationResult = makeImageGenerationResult();
    const bookWithImages = {
      ...MOCK_BOOK,
      status: BookStatus.ImageGen,
      bookPreview: makeBookPreview(),
      imageGenerationResult,
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(bookWithImages));

    render(<BookDetailPage />);

    await waitFor(() => {
      // multiple "Page N" labels appear (book preview + image section) — at least 2 occurrences each
      expect(screen.getAllByText('Page 1').length).toBeGreaterThanOrEqual(2);
      expect(screen.getAllByText('Page 2').length).toBeGreaterThanOrEqual(2);
    });
  });

  it('renders mock image URLs in the image generation section', async () => {
    const imageGenerationResult = makeImageGenerationResult();
    const bookWithImages = {
      ...MOCK_BOOK,
      status: BookStatus.ImageGen,
      bookPreview: makeBookPreview(),
      imageGenerationResult,
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(bookWithImages));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('/mock-images/book-1/cover.svg')).toBeDefined();
    });
  });

  it('renders Back Cover entry in the image generation section', async () => {
    const imageGenerationResult = makeImageGenerationResult();
    const bookWithImages = {
      ...MOCK_BOOK,
      status: BookStatus.ImageGen,
      bookPreview: makeBookPreview(),
      imageGenerationResult,
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(bookWithImages));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('Back Cover')).toBeDefined();
    });
  });

  it('renders without crashing when imageGenerationResult is absent (old books)', async () => {
    const oldBook = {
      ...MOCK_BOOK,
      status: BookStatus.PreviewReady,
      bookPreview: makeBookPreview(),
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(oldBook));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /generated story preview/i })).toBeDefined();
      expect(screen.queryByRole('heading', { name: /images are ready/i })).toBeNull();
    });
  });

  it('shows the authenticated reader for a completed published book', async () => {
    const completeBook: BookDto = {
      ...MOCK_BOOK,
      status: BookStatus.Complete,
      previewPdfUrl: '/files/books/book-1/storybook.pdf',
      bookPreview: makeBookPreview(),
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(completeBook));

    render(<BookDetailPage />);

    expect(
      await screen.findByRole('region', { name: /published book reader/i }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(
        fetchMock.fetchFn.mock.calls.some(([url]) =>
          String(url).endsWith('/books/book-1/images/cover'),
        ),
      ).toBe(true);
    });
  });

  it('does not show the reader without a successful publication marker', async () => {
    const completeBook: BookDto = {
      ...MOCK_BOOK,
      status: BookStatus.Complete,
      previewPdfUrl: null,
      bookPreview: makeBookPreview(),
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(completeBook));

    render(<BookDetailPage />);

    await screen.findByRole('heading', { level: 1, name: "Emma's Story" });
    expect(screen.queryByRole('region', { name: /published book reader/i })).toBeNull();
    expect(fetchMock.fetchFn.mock.calls.some(([url]) => String(url).includes('/images/'))).toBe(
      false,
    );
  });

  // ── PDF section ───────────────────────────────────────────────────────────

  it('shows "Your PDF is ready" heading, Open PDF link, and Download PDF button for a completed book with generated pages', async () => {
    const completeBook: BookDto = {
      ...MOCK_BOOK,
      status: BookStatus.Complete,
      previewPdfUrl: '/files/books/book-1/storybook.pdf',
      bookPreview: makeBookPreview(),
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(completeBook));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /your pdf is ready/i })).toBeDefined();
      expect(screen.getByRole('link', { name: /open pdf/i })).toBeDefined();
      expect(screen.getByRole('button', { name: /download pdf/i })).toBeDefined();
    });
  });

  it('Open PDF link uses the stable API endpoint /books/:id/pdf/preview', async () => {
    const completeBook: BookDto = {
      ...MOCK_BOOK,
      status: BookStatus.Complete,
      previewPdfUrl: '/files/books/book-1/storybook.pdf',
      bookPreview: makeBookPreview(),
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(completeBook));

    render(<BookDetailPage />);

    await waitFor(() => {
      const link = screen.getByRole('link', { name: /open pdf/i }) as HTMLAnchorElement;
      expect(link.getAttribute('href')).toBe('http://localhost:4000/api/books/book-1/pdf/preview');
    });
  });

  it('clicking Open PDF fetches the PDF via the authenticated client and opens a blob URL instead of navigating directly', async () => {
    const user = userEvent.setup();
    const completeBook: BookDto = {
      ...MOCK_BOOK,
      status: BookStatus.Complete,
      previewPdfUrl: '/files/books/book-1/storybook.pdf',
      bookPreview: makeBookPreview(),
    };
    vi.mocked(fetch)
      .mockResolvedValueOnce(mockOk(completeBook))
      .mockResolvedValueOnce(mockPdfBlob());

    const replaceMock = vi.fn();
    const popup = {
      opener: window,
      location: { replace: replaceMock },
      close: vi.fn(),
    } as unknown as Window;
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(popup);

    render(<BookDetailPage />);
    const openLink = await screen.findByRole('link', { name: /open pdf/i });
    await user.click(openLink);

    expect(openSpy).toHaveBeenCalledWith('about:blank', '_blank');
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('blob:mock-url'));

    const calls = fetchMock.fetchFn.mock.calls as [string, RequestInit][];
    const [pdfUrl] = calls[calls.length - 1];
    expect(pdfUrl).toBe('http://localhost:4000/api/books/book-1/pdf/preview');
    expect(global.URL.createObjectURL).toHaveBeenCalled();
    expect(popup.opener).toBeNull();

    openSpy.mockRestore();
  });

  it('shows a useful error and does not fetch the PDF when the browser blocks the new tab', async () => {
    const user = userEvent.setup();
    const completeBook: BookDto = {
      ...MOCK_BOOK,
      status: BookStatus.Complete,
      previewPdfUrl: '/files/books/book-1/storybook.pdf',
      bookPreview: makeBookPreview(),
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(completeBook));
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);

    render(<BookDetailPage />);
    await user.click(await screen.findByRole('link', { name: /open pdf/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/browser blocked the pdf tab/i);
    expect(
      fetchMock.fetchFn.mock.calls.filter(([url]) => String(url).includes('/pdf/preview')),
    ).toHaveLength(0);

    openSpy.mockRestore();
  });

  it('clicking Download PDF fetches the PDF endpoint and triggers a blob download with a safe filename', async () => {
    const user = userEvent.setup();
    const completeBook: BookDto = {
      ...MOCK_BOOK,
      status: BookStatus.Complete,
      previewPdfUrl: '/files/books/book-1/storybook.pdf',
      bookPreview: makeBookPreview(),
    };
    vi.mocked(fetch)
      .mockResolvedValueOnce(mockOk(completeBook))
      .mockResolvedValueOnce(mockPdfBlob());

    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(<BookDetailPage />);
    const downloadButton = await screen.findByRole('button', { name: /download pdf/i });
    await user.click(downloadButton);

    await waitFor(() => {
      expect(global.URL.createObjectURL).toHaveBeenCalled();
    });

    const calls = vi.mocked(fetch).mock.calls as [string, RequestInit][];
    const [downloadUrl] = calls[calls.length - 1];
    expect(downloadUrl).toBe('http://localhost:4000/api/books/book-1/pdf/preview');
    expect(clickSpy).toHaveBeenCalled();
    expect(global.URL.revokeObjectURL).toHaveBeenCalled();

    clickSpy.mockRestore();
  });

  it('disables the Download PDF button and shows "Preparing PDF…" while the download is in progress', async () => {
    const user = userEvent.setup();
    const completeBook: BookDto = {
      ...MOCK_BOOK,
      status: BookStatus.Complete,
      previewPdfUrl: '/files/books/book-1/storybook.pdf',
      bookPreview: makeBookPreview(),
    };

    let resolveDownload: (value: Response) => void = () => {};
    const pendingDownload = new Promise<Response>((resolve) => {
      resolveDownload = resolve;
    });

    vi.mocked(fetch)
      .mockResolvedValueOnce(mockOk(completeBook))
      .mockResolvedValueOnce(pendingDownload as unknown as Response);

    render(<BookDetailPage />);
    const downloadButton = await screen.findByRole('button', { name: /download pdf/i });
    await user.click(downloadButton);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /preparing pdf/i })).toBeDisabled();
    });

    resolveDownload(mockPdfBlob());

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^download pdf$/i })).not.toBeDisabled();
    });
  });

  it('does not trigger a second download while one is already in progress', async () => {
    const user = userEvent.setup();
    const completeBook: BookDto = {
      ...MOCK_BOOK,
      status: BookStatus.Complete,
      previewPdfUrl: '/files/books/book-1/storybook.pdf',
      bookPreview: makeBookPreview(),
    };

    let resolveDownload: (value: Response) => void = () => {};
    const pendingDownload = new Promise<Response>((resolve) => {
      resolveDownload = resolve;
    });

    vi.mocked(fetch)
      .mockResolvedValueOnce(mockOk(completeBook))
      .mockResolvedValueOnce(pendingDownload as unknown as Response);

    render(<BookDetailPage />);
    const downloadButton = await screen.findByRole('button', { name: /download pdf/i });
    await user.click(downloadButton);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /preparing pdf/i })).toBeDisabled();
    });

    const callsBeforeSecondClick = vi.mocked(fetch).mock.calls.length;
    await user.click(screen.getByRole('button', { name: /preparing pdf/i }));
    expect(vi.mocked(fetch).mock.calls.length).toBe(callsBeforeSecondClick);

    resolveDownload(mockPdfBlob());
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^download pdf$/i })).not.toBeDisabled();
    });
  });

  it('shows an error message when the PDF download request fails', async () => {
    const user = userEvent.setup();
    const completeBook: BookDto = {
      ...MOCK_BOOK,
      status: BookStatus.Complete,
      previewPdfUrl: '/files/books/book-1/storybook.pdf',
      bookPreview: makeBookPreview(),
    };
    vi.mocked(fetch)
      .mockResolvedValueOnce(mockOk(completeBook))
      .mockResolvedValueOnce(mockError(500, 'PDF render failed'));

    render(<BookDetailPage />);
    const downloadButton = await screen.findByRole('button', { name: /download pdf/i });
    await user.click(downloadButton);

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain(
        'PDF download failed. Please try again.',
      );
    });
    expect(screen.getByRole('button', { name: /^download pdf$/i })).not.toBeDisabled();
  });

  it('hides the Download PDF button when the book is complete but has no generated pages', async () => {
    const completeBookNoPages: BookDto = {
      ...MOCK_BOOK,
      status: BookStatus.Complete,
      previewPdfUrl: '/files/books/book-1/storybook.pdf',
      bookPreview: { ...makeBookPreview(), pages: [] },
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(completeBookNoPages));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /your pdf is ready/i })).toBeDefined();
    });
    expect(screen.queryByRole('button', { name: /download pdf/i })).toBeNull();
  });

  it('hides the Download PDF button when the book is complete but bookPreview is absent', async () => {
    const completeBookNoPreview: BookDto = {
      ...MOCK_BOOK,
      status: BookStatus.Complete,
      previewPdfUrl: '/files/books/book-1/storybook.pdf',
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(completeBookNoPreview));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /your pdf is ready/i })).toBeDefined();
    });
    expect(screen.queryByRole('button', { name: /download pdf/i })).toBeNull();
  });

  it('shows "Finishing your book…" heading when status is pdf_render', async () => {
    const pdfRenderBook: BookDto = {
      ...MOCK_BOOK,
      status: BookStatus.PdfRender,
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(pdfRenderBook));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /finishing your book/i })).toBeDefined();
    });
  });

  it('shows "Your storybook is being assembled" description when status is pdf_render', async () => {
    const pdfRenderBook: BookDto = {
      ...MOCK_BOOK,
      status: BookStatus.PdfRender,
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(pdfRenderBook));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByText(/your storybook is being assembled/i)).toBeDefined();
    });
  });

  it('shows fallback text when status is complete but previewPdfUrl is null', async () => {
    const completeNoUrl: BookDto = {
      ...MOCK_BOOK,
      status: BookStatus.Complete,
      previewPdfUrl: null,
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(completeNoUrl));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(
        screen.getByText(/book is complete, but pdf link is not available yet/i),
      ).toBeDefined();
    });
  });

  it('does not show Open PDF or Download PDF links when complete without previewPdfUrl', async () => {
    const completeNoUrl: BookDto = {
      ...MOCK_BOOK,
      status: BookStatus.Complete,
      previewPdfUrl: null,
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(completeNoUrl));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.queryByRole('link', { name: /open pdf/i })).toBeNull();
      expect(screen.queryByRole('link', { name: /download pdf/i })).toBeNull();
      expect(screen.queryByRole('button', { name: /download pdf/i })).toBeNull();
    });
  });

  it('shows generation failed message when status is failed, with no download action', async () => {
    const failedBook: BookDto = {
      ...MOCK_BOOK,
      status: BookStatus.Failed,
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(failedBook));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByText(/generation failed/i)).toBeDefined();
    });
    expect(screen.queryByRole('button', { name: /download pdf/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /download pdf/i })).toBeNull();
  });

  it('does not show PDF section for in-progress statuses like image_gen', async () => {
    const imageGenBook: BookDto = {
      ...MOCK_BOOK,
      status: BookStatus.ImageGen,
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(imageGenBook));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: /your pdf is ready/i })).toBeNull();
      expect(screen.queryByRole('heading', { name: /finishing your book/i })).toBeNull();
    });
  });

  // ── Polling ───────────────────────────────────────────────────────────────

  describe('Polling', () => {
    it('polls for updates when status is non-terminal and updates the UI', async () => {
      const generatingBook: BookDto = { ...MOCK_BOOK, status: BookStatus.PdfRender };
      const completeBook: BookDto = {
        ...MOCK_BOOK,
        status: BookStatus.Complete,
        previewPdfUrl: '/files/books/book-1/storybook.pdf',
      };

      vi.mocked(fetch)
        .mockResolvedValueOnce(mockOk(generatingBook))
        .mockResolvedValue(mockOk(completeBook));
      queueProgress(mockOk({ status: 'complete', step: AgentStep.PdfRender }));

      render(<BookDetailPage />);
      await waitFor(() =>
        expect(screen.getByRole('heading', { name: /finishing your book/i })).toBeDefined(),
      );

      await waitFor(() =>
        expect(screen.getByRole('heading', { name: /your pdf is ready/i })).toBeDefined(),
      );
    });

    it('stops polling when status becomes complete', async () => {
      const generatingBook: BookDto = { ...MOCK_BOOK, status: BookStatus.Layout };
      const completeBook: BookDto = {
        ...MOCK_BOOK,
        status: BookStatus.Complete,
        previewPdfUrl: '/files/books/book-1/storybook.pdf',
      };

      vi.mocked(fetch)
        .mockResolvedValueOnce(mockOk(generatingBook))
        .mockResolvedValueOnce(mockOk(completeBook));
      queueProgress(mockOk({ status: 'complete', step: AgentStep.Layout }));

      // The status change re-reads diagnostics. That request is legitimate and
      // unrelated to polling, so its response is held back here and released
      // explicitly below instead of landing whenever the machine gets to it.
      const routedFetch = fetchMock.fetchFn;
      let releaseLateDiagnostics!: () => void;
      const lateDiagnostics = new Promise<Response>((resolve) => {
        releaseLateDiagnostics = () => resolve(mockOk(DEFAULT_DIAGNOSTICS));
      });
      let diagnosticsReads = 0;
      vi.stubGlobal(
        'fetch',
        Object.assign(
          (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
            if (requestKind(input) === 'diagnostics') {
              diagnosticsReads += 1;
              if (diagnosticsReads === 2) {
                routedFetch.mock.calls.push([input, init]);
                return lateDiagnostics;
              }
            }
            return routedFetch(input, init);
          },
          { mock: routedFetch.mock },
        ),
      );

      render(<BookDetailPage />);
      await waitFor(() => expect(screen.getByText('layout')).toBeDefined());

      await waitFor(() =>
        expect(screen.getByRole('heading', { name: /your pdf is ready/i })).toBeDefined(),
      );

      // One progress read reported the terminal run and triggered exactly one
      // book read besides the initial load.
      expect(requestCount('progress')).toBe(1);
      expect(requestCount('book')).toBe(2);
      // The diagnostics re-read is awaited, not raced against.
      await waitFor(() => expect(requestCount('diagnostics')).toBe(2));

      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        const recoverAndElapse = async () => {
          await act(async () => {
            window.dispatchEvent(new Event('online'));
            document.dispatchEvent(new Event('visibilitychange'));
            await vi.advanceTimersByTimeAsync(10_000);
          });
        };

        await recoverAndElapse();
        expect(requestCount('progress')).toBe(1);
        expect(requestCount('book')).toBe(2);

        // The late diagnostics response must not restart polling either.
        await act(async () => {
          releaseLateDiagnostics();
          await vi.advanceTimersByTimeAsync(0);
        });
        await recoverAndElapse();
        expect(requestCount('progress')).toBe(1);
        expect(requestCount('book')).toBe(2);
        expect(requestCount('other')).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it('stops polling when status becomes failed', async () => {
      const generatingBook: BookDto = { ...MOCK_BOOK, status: BookStatus.StoryDraft };
      const failedBook: BookDto = { ...MOCK_BOOK, status: BookStatus.Failed };

      vi.mocked(fetch)
        .mockResolvedValueOnce(mockOk(generatingBook))
        .mockResolvedValueOnce(mockOk(failedBook));
      queueProgress(mockOk({ status: 'failed', step: AgentStep.StoryDraft }));

      // The status change re-reads diagnostics (the second diagnostics request).
      // That request is legitimate and not polling, so it is issued late, after
      // the terminal assertions, instead of whenever the machine gets to it.
      const lateDiagnostics = holdDiagnosticsRequest(2);
      try {
        await withControlledPollTimers(async () => {
          render(<BookDetailPage />);
          await settle();
          expect(screen.getByRole('button', { name: /cancel generation/i })).toBeDefined();
          expectPollingRequests({ progress: 0, book: 1 });

          // One poll tick: the progress read reports the failed run and
          // triggers exactly one full-book read.
          await settle();
          expect(screen.getByText(/generation failed/i)).toBeDefined();
          expectPollingRequests({ progress: 1, book: 2 });

          await recoverAndElapse(3);
          expectPollingRequests({ progress: 1, book: 2 });

          // The late diagnostics read arrives now and must not restart polling.
          lateDiagnostics.release();
          await settle();
          expect(requestCount('diagnostics')).toBe(2);
          await recoverAndElapse(3);
          expectPollingRequests({ progress: 1, book: 2 });
        });
      } finally {
        lateDiagnostics.release();
      }
    });

    it('does not start polling when status is already terminal on initial load', async () => {
      const completeBook: BookDto = {
        ...MOCK_BOOK,
        status: BookStatus.Complete,
        previewPdfUrl: '/files/books/book-1/storybook.pdf',
      };

      vi.mocked(fetch).mockResolvedValueOnce(mockOk(completeBook));

      await withControlledPollTimers(async () => {
        render(<BookDetailPage />);
        await settle();
        expect(screen.getByRole('heading', { name: /your pdf is ready/i })).toBeDefined();
        // The initial book read is the only polling-kind request there ever is.
        expectPollingRequests({ progress: 0, book: 1 });

        // Diagnostics and image reads that follow the render may arrive at any
        // point; only progress and book reads would mean polling started.
        await recoverAndElapse(3);
        await settle();
        expectPollingRequests({ progress: 0, book: 1 });
      });
    });
  });

  // ── Manual refresh button ─────────────────────────────────────────────────

  it('shows "Refresh status" button for non-draft books', async () => {
    const inProgress = { ...MOCK_BOOK, status: BookStatus.StoryPlan };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(inProgress));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /refresh status/i })).toBeDefined();
    });
  });

  it('does not show "Refresh status" button for draft books', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(MOCK_BOOK));

    render(<BookDetailPage />);

    await waitFor(() => screen.getByRole('button', { name: /generate story/i }));

    expect(screen.queryByRole('button', { name: /refresh status/i })).toBeNull();
  });

  it('Refresh status button fetches updated book and shows PDF links', async () => {
    const user = userEvent.setup();
    const generatingBook: BookDto = { ...MOCK_BOOK, status: BookStatus.PdfRender };
    const completeBook: BookDto = {
      ...MOCK_BOOK,
      status: BookStatus.Complete,
      previewPdfUrl: '/files/books/book-1/storybook.pdf',
      bookPreview: makeBookPreview(),
    };

    vi.mocked(fetch)
      .mockResolvedValueOnce(mockOk(generatingBook))
      .mockResolvedValueOnce(mockOk(completeBook));

    render(<BookDetailPage />);
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /finishing your book/i })).toBeDefined(),
    );

    await user.click(screen.getByRole('button', { name: /refresh status/i }));

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /your pdf is ready/i })).toBeDefined(),
    );
    expect(screen.getByRole('link', { name: /open pdf/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /download pdf/i })).toBeDefined();
  });

  // ── Retry generation ──────────────────────────────────────────────────────

  describe('Retry generation', () => {
    it('shows the Retry generation button only for failed books', async () => {
      const failedBook: BookDto = { ...MOCK_BOOK, status: BookStatus.Failed };
      vi.mocked(fetch).mockResolvedValueOnce(mockOk(failedBook));

      render(<BookDetailPage />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /retry generation/i })).toBeDefined();
      });
    });

    it('asks for confirmation before retrying, and does nothing if the user cancels', async () => {
      const user = userEvent.setup();
      const failedBook: BookDto = { ...MOCK_BOOK, status: BookStatus.Failed };
      vi.stubGlobal('confirm', vi.fn().mockReturnValue(false));
      vi.mocked(fetch).mockResolvedValueOnce(mockOk(failedBook));

      render(<BookDetailPage />);
      await waitFor(() => screen.getByRole('button', { name: /retry generation/i }));
      await user.click(screen.getByRole('button', { name: /retry generation/i }));

      expect(window.confirm).toHaveBeenCalled();
      const retryCall = fetchMock.fetchFn.mock.calls.find(([input]) =>
        String(input).includes('/retry-generation'),
      );
      expect(retryCall).toBeUndefined();
    });

    it('does not show the Retry generation button for non-failed books', async () => {
      const inProgress = { ...MOCK_BOOK, status: BookStatus.StoryDraft };
      vi.mocked(fetch).mockResolvedValueOnce(mockOk(inProgress));

      render(<BookDetailPage />);

      await waitFor(() => expect(screen.getByText('story_draft')).toBeDefined());

      expect(screen.queryByRole('button', { name: /retry generation/i })).toBeNull();
    });

    it('calls the retry-generation API when clicked', async () => {
      const user = userEvent.setup();
      const failedBook: BookDto = { ...MOCK_BOOK, status: BookStatus.Failed };
      const retried: BookDto = { ...MOCK_BOOK, status: BookStatus.StoryDraft };
      vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
      vi.mocked(fetch)
        .mockResolvedValueOnce(mockOk(failedBook))
        .mockResolvedValueOnce(mockOk({ book: retried }));

      render(<BookDetailPage />);
      await waitFor(() => screen.getByRole('button', { name: /retry generation/i }));

      await user.click(screen.getByRole('button', { name: /retry generation/i }));

      await waitFor(() => {
        const retryCall = fetchMock.fetchFn.mock.calls.find(([input]) =>
          String(input).includes('/retry-generation'),
        );
        expect(retryCall).toBeDefined();
        const [, init] = retryCall as [unknown, RequestInit | undefined];
        expect(init?.method).toBe('POST');
      });
    });

    it('disables the button while the retry request is in progress', async () => {
      const failedBook: BookDto = { ...MOCK_BOOK, status: BookStatus.Failed };
      vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
      let resolveRetry: (value: Response) => void = () => {};
      const pending = new Promise<Response>((resolve) => {
        resolveRetry = resolve;
      });
      const fetchFn = vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/retry-generation')) return pending;
        if (url.includes('/generation-diagnostics')) {
          return Promise.resolve(mockOk(DEFAULT_DIAGNOSTICS));
        }
        return Promise.resolve(mockOk(failedBook));
      });
      vi.stubGlobal('fetch', fetchFn);

      render(<BookDetailPage />);
      await waitFor(() => screen.getByRole('button', { name: /retry generation/i }));

      fireEvent.click(screen.getByRole('button', { name: /retry generation/i }));

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /retrying/i })).toBeDisabled();
      });

      resolveRetry(mockOk({ book: { ...failedBook, status: BookStatus.StoryDraft } }));

      await waitFor(() => expect(screen.getByText('story_draft')).toBeDefined());
    });

    it('shows a safe error message when the retry request fails', async () => {
      const user = userEvent.setup();
      const failedBook: BookDto = { ...MOCK_BOOK, status: BookStatus.Failed };
      vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
      vi.mocked(fetch)
        .mockResolvedValueOnce(mockOk(failedBook))
        .mockResolvedValueOnce(mockError(500, 'Internal server error'));

      render(<BookDetailPage />);
      await waitFor(() => screen.getByRole('button', { name: /retry generation/i }));

      await user.click(screen.getByRole('button', { name: /retry generation/i }));

      await waitFor(() => {
        expect(screen.getByRole('alert').textContent).toContain('Internal server error');
      });
    });

    it('shows an actionable buy-credits link when retry fails with INSUFFICIENT_CREDITS', async () => {
      const user = userEvent.setup();
      const failedBook: BookDto = { ...MOCK_BOOK, status: BookStatus.Failed };
      vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
      vi.mocked(fetch)
        .mockResolvedValueOnce(mockOk(failedBook))
        .mockResolvedValueOnce(
          mockErrorWithCode(402, 'Insufficient credits', 'INSUFFICIENT_CREDITS'),
        );

      render(<BookDetailPage />);
      await waitFor(() => screen.getByRole('button', { name: /retry generation/i }));

      await user.click(screen.getByRole('button', { name: /retry generation/i }));

      await waitFor(() => {
        expect(screen.getByRole('alert').textContent).toMatch(/enough credits/i);
      });
      const link = within(screen.getByRole('alert')).getByRole('link', {
        name: /buy more credits/i,
      });
      expect(link).toHaveProperty('href', expect.stringContaining('/dashboard/credits'));
    });

    describe('polling resumption', () => {
      it('resumes status/diagnostics polling after a successful retry', async () => {
        const failedBook: BookDto = { ...MOCK_BOOK, status: BookStatus.Failed };
        const retriedBook: BookDto = { ...MOCK_BOOK, status: BookStatus.StoryDraft };
        const completeBook: BookDto = {
          ...MOCK_BOOK,
          status: BookStatus.Complete,
          previewPdfUrl: '/files/books/book-1/storybook.pdf',
        };
        vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));

        vi.mocked(fetch)
          .mockResolvedValueOnce(mockOk(failedBook))
          .mockResolvedValueOnce(mockOk({ book: retriedBook }))
          .mockResolvedValue(mockOk(completeBook));
        queueProgress(mockOk({ status: 'complete', step: AgentStep.PdfRender }));

        render(<BookDetailPage />);
        await waitFor(() => screen.getByRole('button', { name: /retry generation/i }));

        fireEvent.click(screen.getByRole('button', { name: /retry generation/i }));

        await waitFor(() => expect(screen.getByText('story_draft')).toBeDefined());

        await waitFor(() =>
          expect(screen.getByRole('heading', { name: /your pdf is ready/i })).toBeDefined(),
        );
      });
    });
  });

  // ── Regenerate book (complete books) ──────────────────────────────────────

  describe('Regenerate book', () => {
    it('shows a Regenerate book button for complete books instead of Retry generation', async () => {
      const completeBook: BookDto = {
        ...MOCK_BOOK,
        status: BookStatus.Complete,
        previewPdfUrl: '/files/books/book-1/storybook.pdf',
      };
      vi.mocked(fetch).mockResolvedValueOnce(mockOk(completeBook));

      render(<BookDetailPage />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /regenerate book/i })).toBeDefined();
      });
      expect(screen.queryByRole('button', { name: /^retry generation$/i })).toBeNull();
    });

    it('asks for confirmation and calls the regenerate endpoint (not retry-generation) when confirmed', async () => {
      const user = userEvent.setup();
      const completeBook: BookDto = {
        ...MOCK_BOOK,
        status: BookStatus.Complete,
        previewPdfUrl: '/files/books/book-1/storybook.pdf',
      };
      const regenerated: BookDto = { ...MOCK_BOOK, status: BookStatus.CharBuild };
      vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
      vi.mocked(fetch)
        .mockResolvedValueOnce(mockOk(completeBook))
        .mockResolvedValueOnce(mockOk({ book: regenerated }));

      render(<BookDetailPage />);
      await waitFor(() => screen.getByRole('button', { name: /regenerate book/i }));
      await user.click(screen.getByRole('button', { name: /regenerate book/i }));

      expect(window.confirm).toHaveBeenCalled();
      await waitFor(() => {
        const call = fetchMock.fetchFn.mock.calls.find(([input]) =>
          String(input).includes('/regenerate'),
        );
        expect(call).toBeDefined();
      });
      // A complete book always builds a fresh input snapshot — it must never
      // hit retry-generation, which resumes a failed run's frozen input.
      expect(
        fetchMock.fetchFn.mock.calls.find(([input]) => String(input).includes('/retry-generation')),
      ).toBeUndefined();
    });

    it('does nothing when the user cancels the regenerate confirmation', async () => {
      const user = userEvent.setup();
      const completeBook: BookDto = {
        ...MOCK_BOOK,
        status: BookStatus.Complete,
        previewPdfUrl: '/files/books/book-1/storybook.pdf',
      };
      vi.stubGlobal('confirm', vi.fn().mockReturnValue(false));
      vi.mocked(fetch).mockResolvedValueOnce(mockOk(completeBook));

      render(<BookDetailPage />);
      await waitFor(() => screen.getByRole('button', { name: /regenerate book/i }));
      await user.click(screen.getByRole('button', { name: /regenerate book/i }));

      const call = fetchMock.fetchFn.mock.calls.find(([input]) =>
        String(input).includes('/regenerate'),
      );
      expect(call).toBeUndefined();
    });

    it('shows an actionable buy-credits link when regenerate fails with INSUFFICIENT_CREDITS', async () => {
      const user = userEvent.setup();
      const completeBook: BookDto = {
        ...MOCK_BOOK,
        status: BookStatus.Complete,
        previewPdfUrl: '/files/books/book-1/storybook.pdf',
      };
      vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
      vi.mocked(fetch)
        .mockResolvedValueOnce(mockOk(completeBook))
        .mockResolvedValueOnce(
          mockErrorWithCode(402, 'Insufficient credits', 'INSUFFICIENT_CREDITS'),
        );

      render(<BookDetailPage />);
      await waitFor(() => screen.getByRole('button', { name: /regenerate book/i }));
      await user.click(screen.getByRole('button', { name: /regenerate book/i }));

      await waitFor(() => {
        expect(screen.getByRole('alert').textContent).toMatch(/enough credits/i);
      });
      const link = within(screen.getByRole('alert')).getByRole('link', {
        name: /buy more credits/i,
      });
      expect(link).toHaveProperty('href', expect.stringContaining('/dashboard/credits'));
    });

    it('shows a hint banner after saving an edit to a complete book, prompting regeneration', async () => {
      const user = userEvent.setup();
      const completeBook: BookDto = {
        ...MOCK_BOOK,
        status: BookStatus.Complete,
        previewPdfUrl: '/files/books/book-1/storybook.pdf',
      };
      const editedBook: BookDto = { ...completeBook, theme: 'Adventure' };
      vi.mocked(fetch)
        .mockResolvedValueOnce(mockOk(completeBook))
        .mockResolvedValueOnce(mockOk(editedBook));

      render(<BookDetailPage />);
      await waitFor(() => screen.getByRole('button', { name: /^edit$/i }));
      await user.click(screen.getByRole('button', { name: /^edit$/i }));

      const themeInput = screen.getByPlaceholderText(/friendship/i);
      await user.clear(themeInput);
      await user.type(themeInput, 'Adventure');
      await user.click(screen.getByRole('button', { name: /^save$/i }));

      await waitFor(() => {
        expect(screen.getByText(/regenerate the book to update/i)).toBeDefined();
      });
    });

    it('clears the hint banner once regeneration is started', async () => {
      const user = userEvent.setup();
      const completeBook: BookDto = {
        ...MOCK_BOOK,
        status: BookStatus.Complete,
        previewPdfUrl: '/files/books/book-1/storybook.pdf',
      };
      const editedBook: BookDto = { ...completeBook, theme: 'Adventure' };
      const regenerated: BookDto = { ...MOCK_BOOK, status: BookStatus.CharBuild };
      vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
      vi.mocked(fetch)
        .mockResolvedValueOnce(mockOk(completeBook))
        .mockResolvedValueOnce(mockOk(editedBook))
        .mockResolvedValueOnce(mockOk({ book: regenerated }));

      render(<BookDetailPage />);
      await waitFor(() => screen.getByRole('button', { name: /^edit$/i }));
      await user.click(screen.getByRole('button', { name: /^edit$/i }));

      const themeInput = screen.getByPlaceholderText(/friendship/i);
      await user.clear(themeInput);
      await user.type(themeInput, 'Adventure');
      await user.click(screen.getByRole('button', { name: /^save$/i }));

      await waitFor(() => screen.getByText(/regenerate the book to update/i));

      await user.click(screen.getByRole('button', { name: /regenerate book/i }));

      await waitFor(() => {
        expect(screen.queryByText(/regenerate the book to update/i)).toBeNull();
      });
    });
  });

  // ── Cancel generation (Phase G2) ──────────────────────────────────────────

  describe('Cancel generation', () => {
    const ACTIVE_GENERATION_STATUSES = [
      BookStatus.CharBuild,
      BookStatus.StoryPlan,
      BookStatus.PagePlan,
      BookStatus.StoryDraft,
      BookStatus.ChapterGen,
      BookStatus.IllustPlan,
      BookStatus.PreviewReady,
      BookStatus.ImageGen,
      BookStatus.QaReview,
      BookStatus.Layout,
      BookStatus.PdfRender,
    ];

    it.each(ACTIVE_GENERATION_STATUSES)(
      'shows the Cancel generation button for active status %s',
      async (status) => {
        vi.mocked(fetch).mockResolvedValueOnce(mockOk({ ...MOCK_BOOK, status }));
        render(<BookDetailPage />);
        await waitFor(() => {
          expect(screen.getByRole('button', { name: /cancel generation/i })).toBeDefined();
        });
      },
    );

    it.each([BookStatus.Created, BookStatus.Complete, BookStatus.Failed, BookStatus.Cancelled])(
      'does not show the Cancel generation button for terminal/draft status %s',
      async (status) => {
        vi.mocked(fetch).mockResolvedValueOnce(mockOk({ ...MOCK_BOOK, status }));
        render(<BookDetailPage />);
        await waitFor(() => screen.getByRole('heading', { level: 1 }));
        expect(screen.queryByRole('button', { name: /cancel generation/i })).toBeNull();
      },
    );

    it('sends no request when the confirmation is declined', async () => {
      const user = userEvent.setup();
      const activeBook: BookDto = { ...MOCK_BOOK, status: BookStatus.StoryDraft };
      vi.stubGlobal('confirm', vi.fn().mockReturnValue(false));
      vi.mocked(fetch).mockResolvedValueOnce(mockOk(activeBook));

      render(<BookDetailPage />);
      await waitFor(() => screen.getByRole('button', { name: /cancel generation/i }));
      await user.click(screen.getByRole('button', { name: /cancel generation/i }));

      expect(window.confirm).toHaveBeenCalled();
      const cancelCall = fetchMock.fetchFn.mock.calls.find(([input]) =>
        String(input).includes('/cancel'),
      );
      expect(cancelCall).toBeUndefined();
    });

    it('accurately explains durability, provider behavior, and refunds in the confirmation copy', async () => {
      const user = userEvent.setup();
      const activeBook: BookDto = { ...MOCK_BOOK, status: BookStatus.StoryDraft };
      const confirmSpy = vi.fn().mockReturnValue(false);
      vi.stubGlobal('confirm', confirmSpy);
      vi.mocked(fetch).mockResolvedValueOnce(mockOk(activeBook));

      render(<BookDetailPage />);
      await waitFor(() => screen.getByRole('button', { name: /cancel generation/i }));
      await user.click(screen.getByRole('button', { name: /cancel generation/i }));

      const message = confirmSpy.mock.calls[0]?.[0] as string;
      expect(message).toMatch(/permanent|cannot be undone/i);
      expect(message).toMatch(/may continue in the background/i);
      expect(message).toMatch(/its result will not be published/i);
      expect(message).toMatch(/will be refunded/i);
      // Never claims the provider request itself is aborted.
      expect(message).not.toMatch(/\babort/i);
    });

    it('sends exactly one POST /books/:id/cancel request when confirmed', async () => {
      const user = userEvent.setup();
      const activeBook: BookDto = { ...MOCK_BOOK, status: BookStatus.StoryDraft };
      const cancelled: BookDto = { ...MOCK_BOOK, status: BookStatus.Cancelled };
      vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
      vi.mocked(fetch)
        .mockResolvedValueOnce(mockOk(activeBook))
        .mockResolvedValueOnce(mockOk({ book: cancelled, creditsRefunded: 1 }));

      render(<BookDetailPage />);
      await waitFor(() => screen.getByRole('button', { name: /cancel generation/i }));
      await user.click(screen.getByRole('button', { name: /cancel generation/i }));

      await waitFor(() => {
        const cancelCalls = fetchMock.fetchFn.mock.calls.filter(([input]) =>
          String(input).includes('/cancel'),
        );
        expect(cancelCalls.length).toBe(1);
        const [, init] = cancelCalls[0] as [unknown, RequestInit | undefined];
        expect(init?.method).toBe('POST');
      });
    });

    it('cannot submit twice under rapid/double clicks', async () => {
      const activeBook: BookDto = { ...MOCK_BOOK, status: BookStatus.StoryDraft };
      vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
      let resolveCancel: (value: Response) => void = () => {};
      const pending = new Promise<Response>((resolve) => {
        resolveCancel = resolve;
      });
      const fetchFn = vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/cancel')) return pending;
        if (url.includes('/generation-diagnostics')) {
          return Promise.resolve(mockOk(DEFAULT_DIAGNOSTICS));
        }
        return Promise.resolve(mockOk(activeBook));
      });
      vi.stubGlobal('fetch', fetchFn);

      render(<BookDetailPage />);
      await waitFor(() => screen.getByRole('button', { name: /cancel generation/i }));

      const button = screen.getByRole('button', { name: /cancel generation/i });
      fireEvent.click(button);
      fireEvent.click(button);
      fireEvent.click(button);

      const cancelCallsBeforeResolve = fetchFn.mock.calls.filter(([input]) =>
        String(input).includes('/cancel'),
      );
      expect(cancelCallsBeforeResolve.length).toBe(1);

      resolveCancel(
        mockOk({ book: { ...activeBook, status: BookStatus.Cancelled }, creditsRefunded: 1 }),
      );
      await waitFor(() => expect(screen.getByText('cancelled')).toBeDefined());
    });

    it('disables the button and announces a pending/cancelling state while the request is in flight', async () => {
      const activeBook: BookDto = { ...MOCK_BOOK, status: BookStatus.StoryDraft };
      vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
      let resolveCancel: (value: Response) => void = () => {};
      const pending = new Promise<Response>((resolve) => {
        resolveCancel = resolve;
      });
      const fetchFn = vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/cancel')) return pending;
        if (url.includes('/generation-diagnostics')) {
          return Promise.resolve(mockOk(DEFAULT_DIAGNOSTICS));
        }
        return Promise.resolve(mockOk(activeBook));
      });
      vi.stubGlobal('fetch', fetchFn);

      render(<BookDetailPage />);
      await waitFor(() => screen.getByRole('button', { name: /cancel generation/i }));
      fireEvent.click(screen.getByRole('button', { name: /cancel generation/i }));

      await waitFor(() => {
        const button = screen.getByRole('button', { name: /cancelling generation/i });
        expect(button).toBeDisabled();
        expect(button.textContent).toMatch(/cancelling/i);
      });

      resolveCancel(
        mockOk({ book: { ...activeBook, status: BookStatus.Cancelled }, creditsRefunded: 1 }),
      );
      await waitFor(() => expect(screen.getByText('cancelled')).toBeDefined());
    });

    it('replaces book state and shows a refund message when creditsRefunded > 0, dispatching credits-updated', async () => {
      const user = userEvent.setup();
      const activeBook: BookDto = { ...MOCK_BOOK, status: BookStatus.StoryDraft };
      const cancelled: BookDto = { ...MOCK_BOOK, status: BookStatus.Cancelled };
      vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
      vi.mocked(fetch)
        .mockResolvedValueOnce(mockOk(activeBook))
        .mockResolvedValueOnce(mockOk({ book: cancelled, creditsRefunded: 1 }));

      const onCreditsUpdated = vi.fn();
      window.addEventListener(CREDITS_UPDATED_EVENT, onCreditsUpdated);

      render(<BookDetailPage />);
      await waitFor(() => screen.getByRole('button', { name: /cancel generation/i }));
      await user.click(screen.getByRole('button', { name: /cancel generation/i }));

      await waitFor(() => {
        expect(screen.getByRole('status').textContent).toMatch(
          /generation cancelled\. 1 credit refunded\./i,
        );
      });
      expect(screen.getByText('cancelled')).toBeDefined();
      expect(onCreditsUpdated).toHaveBeenCalledTimes(1);

      window.removeEventListener(CREDITS_UPDATED_EVENT, onCreditsUpdated);
    });

    it('shows a "no credit charge found" message when creditsRefunded is 0, without dispatching credits-updated', async () => {
      const user = userEvent.setup();
      const activeBook: BookDto = { ...MOCK_BOOK, status: BookStatus.StoryDraft };
      const cancelled: BookDto = { ...MOCK_BOOK, status: BookStatus.Cancelled };
      vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
      vi.mocked(fetch)
        .mockResolvedValueOnce(mockOk(activeBook))
        .mockResolvedValueOnce(mockOk({ book: cancelled, creditsRefunded: 0 }));

      const onCreditsUpdated = vi.fn();
      window.addEventListener(CREDITS_UPDATED_EVENT, onCreditsUpdated);

      render(<BookDetailPage />);
      await waitFor(() => screen.getByRole('button', { name: /cancel generation/i }));
      await user.click(screen.getByRole('button', { name: /cancel generation/i }));

      await waitFor(() => {
        expect(screen.getByRole('status').textContent).toMatch(
          /generation cancelled\. no credit charge was found to refund\./i,
        );
      });
      expect(onCreditsUpdated).not.toHaveBeenCalled();

      window.removeEventListener(CREDITS_UPDATED_EVENT, onCreditsUpdated);
    });

    it('pluralizes the refund message for more than one credit', async () => {
      const user = userEvent.setup();
      const activeBook: BookDto = { ...MOCK_BOOK, status: BookStatus.StoryDraft };
      const cancelled: BookDto = { ...MOCK_BOOK, status: BookStatus.Cancelled };
      vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
      vi.mocked(fetch)
        .mockResolvedValueOnce(mockOk(activeBook))
        .mockResolvedValueOnce(mockOk({ book: cancelled, creditsRefunded: 2 }));

      render(<BookDetailPage />);
      await waitFor(() => screen.getByRole('button', { name: /cancel generation/i }));
      await user.click(screen.getByRole('button', { name: /cancel generation/i }));

      await waitFor(() => {
        expect(screen.getByRole('status').textContent).toMatch(
          /generation cancelled\. 2 credits refunded\./i,
        );
      });
    });

    it('shows a calm "already cancelled" outcome and refetches on BOOK_ALREADY_CANCELLED', async () => {
      const user = userEvent.setup();
      const activeBook: BookDto = { ...MOCK_BOOK, status: BookStatus.StoryDraft };
      const alreadyCancelled: BookDto = { ...MOCK_BOOK, status: BookStatus.Cancelled };
      vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
      vi.mocked(fetch)
        .mockResolvedValueOnce(mockOk(activeBook))
        .mockResolvedValueOnce(
          mockErrorWithCode(409, 'Book generation already cancelled', 'BOOK_ALREADY_CANCELLED'),
        )
        .mockResolvedValueOnce(mockOk(alreadyCancelled));

      render(<BookDetailPage />);
      await waitFor(() => screen.getByRole('button', { name: /cancel generation/i }));
      await user.click(screen.getByRole('button', { name: /cancel generation/i }));

      await waitFor(() => {
        expect(screen.getByRole('status').textContent).toMatch(/already cancelled/i);
      });
      expect(screen.getByText('cancelled')).toBeDefined();
      // A calm status outcome, not a generic failure alert.
      expect(screen.queryByRole('alert')).toBeNull();
      const getCalls = fetchMock.fetchFn.mock.calls.filter(
        ([input]) => String(input) === 'http://localhost:4000/api/books/book-1',
      );
      expect(getCalls.length).toBeGreaterThanOrEqual(2);
    });

    it('refetches and shows an honest message on BOOK_NOT_IN_PROGRESS after completion won the race, without claiming a refund', async () => {
      const user = userEvent.setup();
      const activeBook: BookDto = { ...MOCK_BOOK, status: BookStatus.StoryDraft };
      const completedBook: BookDto = {
        ...MOCK_BOOK,
        status: BookStatus.Complete,
        previewPdfUrl: '/files/books/book-1/storybook.pdf',
      };
      vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
      vi.mocked(fetch)
        .mockResolvedValueOnce(mockOk(activeBook))
        .mockResolvedValueOnce(
          mockErrorWithCode(409, 'Book is not currently generating', 'BOOK_NOT_IN_PROGRESS'),
        )
        .mockResolvedValueOnce(mockOk(completedBook));

      render(<BookDetailPage />);
      await waitFor(() => screen.getByRole('button', { name: /cancel generation/i }));
      await user.click(screen.getByRole('button', { name: /cancel generation/i }));

      await waitFor(() => {
        expect(screen.getByRole('alert').textContent).toMatch(/already finished successfully/i);
      });
      // Must never falsely claim a refund occurred (a negative statement
      // like "nothing was refunded" is fine — a positive credit count is not).
      expect(screen.getByRole('alert').textContent).not.toMatch(/\d+ credit/i);
      expect(screen.getByText('complete')).toBeDefined();
    });

    it('keeps the active book state and allows retry on a generic/transient cancellation failure', async () => {
      const user = userEvent.setup();
      const activeBook: BookDto = { ...MOCK_BOOK, status: BookStatus.StoryDraft };
      const cancelled: BookDto = { ...MOCK_BOOK, status: BookStatus.Cancelled };
      vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
      vi.mocked(fetch)
        .mockResolvedValueOnce(mockOk(activeBook))
        .mockResolvedValueOnce(mockError(500, 'Internal server error'))
        .mockResolvedValueOnce(mockOk({ book: cancelled, creditsRefunded: 1 }));

      render(<BookDetailPage />);
      await waitFor(() => screen.getByRole('button', { name: /cancel generation/i }));
      await user.click(screen.getByRole('button', { name: /cancel generation/i }));

      await waitFor(() => {
        expect(screen.getByRole('alert').textContent).toContain('Internal server error');
      });
      // Book state (still actively generating) is preserved, and the button is retryable.
      expect(screen.getByText('story_draft')).toBeDefined();
      const retryButton = screen.getByRole('button', { name: /cancel generation/i });
      expect(retryButton).not.toBeDisabled();

      await user.click(retryButton);
      await waitFor(() => expect(screen.getByText('cancelled')).toBeDefined());
    });

    describe('polling interaction', () => {
      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      });
      afterEach(() => {
        vi.useRealTimers();
      });

      it('stops polling once the returned status is Cancelled', async () => {
        const activeBook: BookDto = { ...MOCK_BOOK, status: BookStatus.StoryDraft };
        const cancelled: BookDto = { ...MOCK_BOOK, status: BookStatus.Cancelled };
        vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
        vi.mocked(fetch)
          .mockResolvedValueOnce(mockOk(activeBook))
          .mockResolvedValueOnce(mockOk({ book: cancelled, creditsRefunded: 1 }));

        // The describe's fake setInterval never touches the hook, which polls
        // through setTimeout; drive that chain directly instead.
        await withControlledPollTimers(async () => {
          render(<BookDetailPage />);
          await settle();
          expect(screen.getByRole('button', { name: /cancel generation/i })).toBeDefined();
          expectPollingRequests({ progress: 0, book: 1 });

          // One live poll tick, so the loop is demonstrably running when the
          // cancellation lands.
          await settle();
          expectPollingRequests({ progress: 1, book: 1 });

          fireEvent.click(screen.getByRole('button', { name: /cancel generation/i }));
          await settle();
          expect(screen.getByText('cancelled')).toBeDefined();
          // The cancellation is one POST whose response already carries the
          // book: neither a progress read nor a book read follows it.
          expect(requestCount('cancel')).toBe(1);
          expectPollingRequests({ progress: 1, book: 1 });

          await recoverAndElapse(3);
          expect(requestCount('cancel')).toBe(1);
          expectPollingRequests({ progress: 1, book: 1 });
        });
      });

      it('does not let a stale in-flight poll response overwrite an already-applied cancellation', async () => {
        const activeBook: BookDto = { ...MOCK_BOOK, status: BookStatus.StoryDraft };
        const cancelled: BookDto = { ...MOCK_BOOK, status: BookStatus.Cancelled };
        vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));

        // The poll tick's GET .../book-1 resolves *after* the cancel POST,
        // simulating an in-flight request that started before the user
        // clicked Cancel but lands after the cancellation already applied.
        let resolveStalePoll: (value: Response) => void = () => {};
        const stalePoll = new Promise<Response>((resolve) => {
          resolveStalePoll = resolve;
        });
        let pollGetCount = 0;
        const fetchFn = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          if (url.includes('/generation-diagnostics')) {
            return Promise.resolve(mockOk(DEFAULT_DIAGNOSTICS));
          }
          if (url.includes('/cancel')) {
            return Promise.resolve(mockOk({ book: cancelled, creditsRefunded: 1 }));
          }
          if (init?.method === undefined || init.method === 'GET') {
            pollGetCount += 1;
            if (pollGetCount === 1) return Promise.resolve(mockOk(activeBook));
            return stalePoll;
          }
          return Promise.resolve(mockOk(activeBook));
        });
        vi.stubGlobal('fetch', fetchFn);

        render(<BookDetailPage />);
        await waitFor(() => screen.getByRole('button', { name: /cancel generation/i }));

        // Trigger the poll tick — its GET is now in flight (pollGetCount === 2, unresolved).
        await act(async () => {
          await vi.advanceTimersByTimeAsync(2500);
        });

        // Cancel completes while the stale poll GET is still pending.
        fireEvent.click(screen.getByRole('button', { name: /cancel generation/i }));
        await waitFor(() => expect(screen.getByText('cancelled')).toBeDefined());

        // Now let the stale poll response (still reporting the old active status) resolve.
        resolveStalePoll(mockOk(activeBook));
        await act(async () => {
          await Promise.resolve();
        });

        // The stale response must not have reverted the cancelled status.
        expect(screen.getByText('cancelled')).toBeDefined();
        expect(screen.queryByRole('button', { name: /cancel generation/i })).toBeNull();
      });
    });

    it('makes a cancelled book eligible for Regenerate book (not Retry generation)', async () => {
      const cancelledBook: BookDto = { ...MOCK_BOOK, status: BookStatus.Cancelled };
      vi.mocked(fetch).mockResolvedValueOnce(mockOk(cancelledBook));

      render(<BookDetailPage />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /regenerate book/i })).toBeDefined();
      });
      expect(screen.queryByRole('button', { name: /^retry generation$/i })).toBeNull();
    });

    it('calls the regenerate endpoint (not retry-generation) for a cancelled book', async () => {
      const user = userEvent.setup();
      const cancelledBook: BookDto = { ...MOCK_BOOK, status: BookStatus.Cancelled };
      const regenerated: BookDto = { ...MOCK_BOOK, status: BookStatus.CharBuild };
      vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
      vi.mocked(fetch)
        .mockResolvedValueOnce(mockOk(cancelledBook))
        .mockResolvedValueOnce(mockOk({ book: regenerated }));

      render(<BookDetailPage />);
      await waitFor(() => screen.getByRole('button', { name: /regenerate book/i }));
      await user.click(screen.getByRole('button', { name: /regenerate book/i }));

      await waitFor(() => {
        const call = fetchMock.fetchFn.mock.calls.find(([input]) =>
          String(input).includes('/regenerate'),
        );
        expect(call).toBeDefined();
      });
      expect(
        fetchMock.fetchFn.mock.calls.find(([input]) => String(input).includes('/retry-generation')),
      ).toBeUndefined();
    });

    it('keeps a previously published PDF downloadable after a cancelled regeneration', async () => {
      const cancelledWithPriorPdf: BookDto = {
        ...MOCK_BOOK,
        status: BookStatus.Cancelled,
        previewPdfUrl: '/files/books/book-1/storybook.pdf',
        bookPreview: makeBookPreview(),
      };
      vi.mocked(fetch).mockResolvedValueOnce(mockOk(cancelledWithPriorPdf));

      render(<BookDetailPage />);

      await waitFor(() => {
        expect(
          screen.getByRole('heading', { name: /previous pdf still available/i }),
        ).toBeDefined();
      });
      expect(screen.getByRole('link', { name: /open pdf/i })).toBeDefined();
      expect(screen.getByRole('button', { name: /download pdf/i })).toBeDefined();
    });

    it('hides the PDF panel (with a cancellation note) when a cancelled book never published a PDF', async () => {
      const cancelledNoPdf: BookDto = { ...MOCK_BOOK, status: BookStatus.Cancelled };
      vi.mocked(fetch).mockResolvedValueOnce(mockOk(cancelledNoPdf));

      render(<BookDetailPage />);

      await waitFor(() => {
        expect(screen.getByText(/cancelled before a pdf was produced/i)).toBeDefined();
      });
      expect(screen.queryByRole('link', { name: /open pdf/i })).toBeNull();
    });
  });

  // ── Status messages ───────────────────────────────────────────────────────

  it('shows the durable pdf_render stage in the generation banner', async () => {
    const pdfRenderBook: BookDto = { ...MOCK_BOOK, status: BookStatus.PdfRender };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(pdfRenderBook));
    queueProgress(mockOk({ status: 'running', step: AgentStep.PdfRender }));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(
        screen.getByText(/finishing your book.*this draft can no longer be edited/i),
      ).toBeDefined();
    });
  });

  it('shows the durable qa_review stage in the generation banner', async () => {
    const reviewBook: BookDto = { ...MOCK_BOOK, status: BookStatus.StoryPlan };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(reviewBook));
    queueProgress(mockOk({ status: 'running', step: AgentStep.QaReview }));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(
        screen.getByText(/polishing your story.*this draft can no longer be edited/i),
      ).toBeDefined();
    });
  });

  it('uses the durable run step instead of the coarse Book status', async () => {
    const coarseBook: BookDto = { ...MOCK_BOOK, status: BookStatus.CharBuild };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(coarseBook));
    queueProgress(mockOk({ status: 'running', step: AgentStep.ImageGen }));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(
        screen.getByText(/creating illustrations.*this draft can no longer be edited/i),
      ).toBeDefined();
    });
    expect(screen.queryByText(/building character profile/i)).toBeNull();
  });

  it('shows queue wait without inventing a pipeline stage', async () => {
    const queuedBook: BookDto = { ...MOCK_BOOK, status: BookStatus.CharBuild };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(queuedBook));
    queueProgress(mockOk({ status: 'queued', step: null }));

    render(<BookDetailPage />);

    await waitFor(() => {
      expect(
        screen.getByText(/preparing your story.*this draft can no longer be edited/i),
      ).toBeDefined();
    });
  });

  it('does not show the generating status banner for complete status', async () => {
    const completeBook: BookDto = {
      ...MOCK_BOOK,
      status: BookStatus.Complete,
      previewPdfUrl: null,
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockOk(completeBook));

    render(<BookDetailPage />);

    await waitFor(() =>
      expect(
        screen.getByText(/book is complete, but pdf link is not available yet/i),
      ).toBeDefined(),
    );

    expect(screen.queryByText(/generation in progress/i)).toBeNull();
  });

  // ── Generation diagnostics panel ──────────────────────────────────────────

  describe('Generation diagnostics panel', () => {
    it('does not fetch or render developer diagnostics and internal asset keys by default', async () => {
      vi.stubEnv('NEXT_PUBLIC_ENABLE_DEVELOPER_DIAGNOSTICS', '');
      const bookWithImages: BookDto = {
        ...MOCK_BOOK,
        status: BookStatus.Complete,
        bookPreview: makeBookPreview(),
        imageGenerationResult: makeImageGenerationResult(),
        previewPdfUrl: null,
      };
      vi.mocked(fetch).mockResolvedValueOnce(mockOk(bookWithImages));

      render(<BookDetailPage />);

      await waitFor(() => {
        expect(screen.getByRole('heading', { name: /generated story preview/i })).toBeDefined();
      });

      expect(screen.queryByTestId('generation-diagnostics')).toBeNull();
      expect(screen.queryByRole('heading', { name: /images are ready/i })).toBeNull();
      expect(screen.queryByText('/mock-images/book-1/cover.svg')).toBeNull();
      expect(
        fetchMock.fetchFn.mock.calls.some(([input]) =>
          String(input).includes('/generation-diagnostics'),
        ),
      ).toBe(false);
    });

    it('renders published edition A and failed attempt B in separate sections with their own provenance', async () => {
      const failedBook: BookDto = { ...MOCK_BOOK, status: BookStatus.Failed };
      vi.mocked(fetch).mockResolvedValueOnce(mockOk(failedBook));
      queueDiagnostics(
        mockOk(
          makeDiagnostics({
            status: BookStatus.Failed,
            pdfStorage: { driver: 'local', keyPresent: true, previewAvailable: true },
            publishedEdition: makeEdition({
              generationRecord: {
                storyModel: 'gpt-4o-mini',
                imageModel: 'gpt-image-1',
                resume: null,
                imageFailures: [],
              },
            }),
            latestAttempt: makeAttempt({
              status: 'failed',
              timestamps: {
                ...RUN_TIMESTAMPS,
                startedAt: '2026-02-01T00:00:01.000Z',
                failedAt: '2026-02-01T00:00:11.500Z',
              },
              runWallClockDurationMs: 10_500,
              error: {
                code: 'PROVIDER_PROVIDER_ERROR',
                message: 'Image provider returned an error after 3 attempts.',
                failedStep: AgentStep.ImageGen,
              },
              providerUsage: mockLedger('openai', 2),
            }),
          }),
        ),
      );

      render(<BookDetailPage />);

      await waitFor(() => {
        expect(screen.getByTestId('generation-diagnostics')).toBeDefined();
      });
      const edition = within(screen.getByRole('region', { name: 'Published edition' }));
      expect(edition.getByText('run-a:1')).toBeDefined();
      expect(edition.getByText('run-a')).toBeDefined();
      expect(edition.getByText('2026-01-01T00:01:06.000Z')).toBeDefined();
      expect(edition.getByText('1m 5s')).toBeDefined();
      expect(edition.getByText('gpt-4o-mini')).toBeDefined();
      expect(edition.getByText('6 provider calls, 0 paid')).toBeDefined();
      expect(edition.getByText('ready')).toBeDefined();
      expect(edition.queryByText(/run-b/)).toBeNull();
      expect(edition.queryByText(/Image provider returned an error/)).toBeNull();

      const attempt = within(screen.getByRole('region', { name: 'Latest generation attempt' }));
      expect(attempt.getByText('run-b')).toBeDefined();
      expect(attempt.getByText('failed (regenerate)')).toBeDefined();
      expect(attempt.getByText('not published')).toBeDefined();
      expect(attempt.getByText('2026-02-01T00:00:11.500Z')).toBeDefined();
      expect(attempt.getByText('10.5s')).toBeDefined();
      expect(attempt.getByText('2 provider calls, 0 paid')).toBeDefined();
      expect(attempt.getByText('openai')).toBeDefined();
      expect(
        attempt.getByText(
          (_, element) =>
            element?.tagName.toLowerCase() === 'p' &&
            element.textContent === 'Failed step: image_gen',
        ),
      ).toBeDefined();
      expect(attempt.getByText('Image provider returned an error after 3 attempts.')).toBeDefined();
      expect(attempt.getByText(/try again later, or check diagnostics/i)).toBeDefined();
      expect(attempt.queryByText('run-a')).toBeNull();
      expect(attempt.queryByText(/6 provider calls/)).toBeNull();
    });

    it('shows policy refusal guidance without the temporary failure message', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(mockOk({ ...MOCK_BOOK, status: BookStatus.Failed }));
      queueDiagnostics(
        mockOk(
          makeDiagnostics({
            status: BookStatus.Failed,
            latestAttempt: makeAttempt({
              status: 'failed',
              error: { code: 'GENERATION_REFUSAL', message: null, failedStep: AgentStep.ImageGen },
            }),
          }),
        ),
      );

      render(<BookDetailPage />);

      expect(await screen.findByText(/review the book inputs before regenerating/i)).toBeDefined();
      expect(screen.queryByText(/try again later, or check diagnostics/i)).toBeNull();
    });

    it('shows explicit unavailable states instead of falling back to the published usage', async () => {
      const cancelledBook: BookDto = { ...MOCK_BOOK, status: BookStatus.Cancelled };
      vi.mocked(fetch).mockResolvedValueOnce(mockOk(cancelledBook));
      queueDiagnostics(
        mockOk(
          makeDiagnostics({
            status: BookStatus.Cancelled,
            publishedEdition: makeEdition({
              edition: 'legacy',
              sourceGenerationRun: {
                availability: 'unavailable',
                reason: 'legacy_publication',
                runId: null,
              },
              baseGenerationUsage: {
                availability: 'unavailable',
                reason: 'source_run_unavailable',
              },
            }),
            latestAttempt: makeAttempt({
              status: 'cancelled',
              timestamps: { ...RUN_TIMESTAMPS, cancelledAt: '2026-02-01T00:00:03.000Z' },
            }),
          }),
        ),
      );

      render(<BookDetailPage />);

      await waitFor(() => {
        expect(screen.getByTestId('generation-diagnostics')).toBeDefined();
      });
      const edition = within(screen.getByRole('region', { name: 'Published edition' }));
      expect(edition.getByText('Unavailable (published before run tracking)')).toBeDefined();
      expect(edition.getByText('Unavailable (source run not recorded)')).toBeDefined();
      expect(edition.queryByText('Source run wall clock:')).toBeNull();

      const attempt = within(screen.getByRole('region', { name: 'Latest generation attempt' }));
      expect(attempt.getByText('Unavailable (never started by a worker)')).toBeDefined();
      expect(attempt.getByText('Started:').nextSibling?.textContent).toBe('not recorded');
      expect(attempt.getByText('Run wall clock:').nextSibling?.textContent).toBe('not recorded');
      expect(attempt.queryByText('Providers:')).toBeNull();
    });

    it('labels a revised edition and its base-generation usage, and recent logs as book-level history', async () => {
      const book: BookDto = { ...MOCK_BOOK, status: BookStatus.Complete };
      vi.mocked(fetch).mockResolvedValueOnce(mockOk(book));
      queueDiagnostics(
        mockOk(
          makeDiagnostics({
            status: BookStatus.Complete,
            publishedEdition: makeEdition({ edition: 'rev-1:1', revisedAfterGeneration: true }),
            latestAttempt: makeAttempt({
              runId: 'run-a',
              kind: 'initial',
              status: 'completed',
              isPublishedSource: true,
            }),
            recentLogs: [
              { step: AgentStep.ImageGen, status: 'success', attempt: 1, createdAt: 'x' },
              { step: AgentStep.StoryPlan, status: 'success', attempt: 1, createdAt: 'y' },
            ],
          }),
        ),
      );

      render(<BookDetailPage />);

      await waitFor(() => {
        expect(screen.getByTestId('generation-diagnostics')).toBeDefined();
      });
      const edition = within(screen.getByRole('region', { name: 'Published edition' }));
      expect(edition.getByText('rev-1:1')).toBeDefined();
      expect(edition.getByText(/Includes page revisions made after the source run/)).toBeDefined();
      expect(edition.getByText(/Base generation usage covers the source run only/)).toBeDefined();
      const attempt = within(screen.getByRole('region', { name: 'Latest generation attempt' }));
      expect(attempt.getByText('source of the published edition')).toBeDefined();
      const logs = within(screen.getByRole('region', { name: 'Book-level recent logs' }));
      expect(
        logs.getByText(/2 most recent log entries for this book across all runs/),
      ).toBeDefined();
      expect(logs.getByText(/not scoped to the latest attempt/)).toBeDefined();
    });

    it('renders explicit empty states when nothing is published or attempted', async () => {
      const book: BookDto = { ...MOCK_BOOK, status: BookStatus.CharBuild };
      vi.mocked(fetch).mockResolvedValueOnce(mockOk(book));
      queueDiagnostics(mockOk(makeDiagnostics({ status: BookStatus.CharBuild })));

      render(<BookDetailPage />);

      await waitFor(() => {
        const panel = within(screen.getByTestId('generation-diagnostics'));
        expect(panel.getByText('No published edition yet.')).toBeDefined();
        expect(panel.getByText('No generation attempt recorded.')).toBeDefined();
      });
    });

    it('shows the published edition character personalization diagnostics from the API', async () => {
      const book: BookDto = { ...MOCK_BOOK, status: BookStatus.Complete };
      vi.mocked(fetch).mockResolvedValueOnce(mockOk(book));
      queueDiagnostics(
        mockOk(
          makeDiagnostics({
            status: BookStatus.Complete,
            publishedEdition: makeEdition({
              characterPersonalization: {
                hasReferencePhoto: true,
                characterProfileCreated: true,
                characterSheetGenerated: false,
                pagePromptsIncludeConsistencyData: true,
                characterReferenceAvailable: false,
                characterReferenceUsedForImages: false,
                imageGenerationMode: 'text-to-image',
              },
            }),
          }),
        ),
      );

      render(<BookDetailPage />);

      await waitFor(() => {
        const panel = within(screen.getByRole('region', { name: 'Published edition' }));
        expect(panel.getByText(/character personalization/i)).toBeDefined();
        expect(panel.getByText('Reference photo:')).toBeDefined();
        expect(panel.getByText('Character profile:')).toBeDefined();
        expect(panel.getByText('Character sheet:')).toBeDefined();
        expect(panel.getByText('Consistent prompts:')).toBeDefined();
        // 3 of the 4 flags are true (✓), 1 is false (—).
        expect(panel.getAllByText('✓')).toHaveLength(3);
        expect(panel.getAllByText('—').length).toBeGreaterThanOrEqual(1);
      });
    });

    it('shows the read-time PDF storage observation for the published edition', async () => {
      const completeBook: BookDto = {
        ...MOCK_BOOK,
        status: BookStatus.Complete,
        previewPdfUrl: '/files/books/book-1/storybook.pdf',
      };
      vi.mocked(fetch).mockResolvedValueOnce(mockOk(completeBook));
      queueDiagnostics(
        mockOk(
          makeDiagnostics({
            status: BookStatus.Complete,
            publishedEdition: makeEdition(),
            pdfStorage: { driver: 'local', keyPresent: true, previewAvailable: false },
          }),
        ),
      );

      render(<BookDetailPage />);

      await waitFor(() => {
        const panel = within(screen.getByRole('region', { name: 'Published edition' }));
        expect(panel.getByText('PDF:')).toBeDefined();
        expect(panel.getByText('not found in storage (checked now)')).toBeDefined();
      });
    });

    it('does not crash and shows the book normally when the diagnostics request fails', async () => {
      const generatingBook: BookDto = { ...MOCK_BOOK, status: BookStatus.StoryPlan };
      vi.mocked(fetch).mockResolvedValueOnce(mockOk(generatingBook));
      queueDiagnostics(mockError(500, 'Internal server error'));

      render(<BookDetailPage />);

      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 1, name: "Emma's Story" })).toBeDefined();
        expect(screen.getByText('story_plan')).toBeDefined();
      });
      expect(screen.queryByTestId('generation-diagnostics')).toBeNull();
    });

    describe('polling', () => {
      it('keeps developer diagnostics separate from compact progress polling', async () => {
        const generatingBook: BookDto = { ...MOCK_BOOK, status: BookStatus.ImageGen };
        vi.mocked(fetch)
          .mockResolvedValueOnce(mockOk(generatingBook))
          .mockResolvedValue(mockOk(generatingBook));
        queueDiagnostics(
          mockOk(
            makeDiagnostics({
              status: BookStatus.ImageGen,
              latestAttempt: makeAttempt({ runId: 'run-live' }),
            }),
          ),
        );
        queueProgress(mockOk({ status: 'running', step: AgentStep.ImageGen }));
        queueProgress(mockOk({ status: 'running', step: AgentStep.ImageGen }));

        render(<BookDetailPage />);

        await waitFor(() => {
          const panel = within(screen.getByTestId('generation-diagnostics'));
          expect(panel.getByText('run-live')).toBeDefined();
        });

        await act(async () => {
          window.dispatchEvent(new Event('online'));
        });

        await waitFor(() => {
          const progressCalls = fetchMock.fetchFn.mock.calls.filter(([input]) =>
            String(input).includes('/generation-progress'),
          );
          expect(progressCalls.length).toBeGreaterThanOrEqual(2);
        });
        const diagnosticsCalls = fetchMock.fetchFn.mock.calls.filter(([input]) =>
          String(input).includes('/generation-diagnostics'),
        );
        expect(diagnosticsCalls).toHaveLength(1);
      });

      it('stops fetching diagnostics once status becomes terminal', async () => {
        const generatingBook: BookDto = { ...MOCK_BOOK, status: BookStatus.StoryDraft };
        const failedBook: BookDto = { ...MOCK_BOOK, status: BookStatus.Failed };
        vi.mocked(fetch)
          .mockResolvedValueOnce(mockOk(generatingBook))
          .mockResolvedValueOnce(mockOk(failedBook));
        queueDiagnostics(mockOk(makeDiagnostics({ status: BookStatus.StoryDraft })));
        queueDiagnostics(
          mockOk(
            makeDiagnostics({
              status: BookStatus.Failed,
              latestAttempt: makeAttempt({
                status: 'failed',
                error: {
                  code: 'PROVIDER_TIMEOUT',
                  message: 'Story provider timed out.',
                  failedStep: AgentStep.StoryDraft,
                },
              }),
            }),
          ),
        );
        queueProgress(mockOk({ status: 'failed', step: AgentStep.StoryDraft }));

        await withControlledPollTimers(async () => {
          render(<BookDetailPage />);
          await settle();
          expect(screen.getByRole('button', { name: /cancel generation/i })).toBeDefined();
          // The first diagnostics read, for the generating status.
          expect(requestCount('diagnostics')).toBe(1);

          // One poll tick: the run is reported failed and the book re-read.
          await settle();
          expect(screen.getByText(/generation failed/i)).toBeDefined();

          // The status change legitimately re-reads diagnostics once. Settle that
          // request (issued, answered and rendered) before asserting that nothing
          // follows it, so it cannot be mistaken for a later read.
          await settle();
          expect(requestCount('diagnostics')).toBe(2);
          expect(
            within(screen.getByTestId('generation-diagnostics')).getByText(
              'Story provider timed out.',
            ),
          ).toBeDefined();

          await recoverAndElapse(3);
          expect(requestCount('diagnostics')).toBe(2);
          // Nor did terminal recovery fall back to progress or book polling.
          expectPollingRequests({ progress: 1, book: 2 });
        });
      });
    });
  });
});
