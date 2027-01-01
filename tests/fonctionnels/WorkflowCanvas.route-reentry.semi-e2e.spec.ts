import { expect, test, type Page, type Route } from '@playwright/test';
import { corsHeadersFor, fakeAccessTokenFor, handleCorsPreflight } from './semiE2eCors';

const workflowId = '64f000000000000000000001';
const now = '2026-03-29T12:00:00.000Z';

const prototypes = ['a', 'b', 'c'].map((suffix, index) => ({
  id: `64f00000000000000000010${index}`,
  name: `Agent ${suffix}`,
  description: 'assistant',
  systemPrompt: 'x',
  provider: 'gemini',
  model: 'gemini-2.0-flash',
  capabilities: [],
  tools: [],
  toolSelections: [],
}));

const instances = prototypes.map((prototype, index) => {
  const position = { x: 300 + index * 520, y: 200 + (index % 2) * 380 };
  return {
    id: `64f00000000000000000020${index}`,
    prototypeId: prototype.id,
    workflowId,
    name: prototype.name,
    position,
    chatMessages: Array.from({ length: 30 }, (_, messageIndex) => ({
      sender: messageIndex % 2 === 0 ? 'user' : 'agent',
      text: `Message ${messageIndex} ${'long '.repeat(20)}`,
      timestamp: now,
    })),
    isMinimized: false,
    isMaximized: false,
    configuration_json: {
      role: 'assistant',
      model: 'gemini-2.0-flash',
      llmProvider: 'gemini',
      systemPrompt: 'x',
      capabilities: [],
      tools: [],
      toolSelections: [],
      historyConfig: {},
      outputConfig: {},
      position,
    },
  };
});

const workspacePayload = {
  workflow: {
    id: workflowId,
    _id: workflowId,
    name: 'Workflow reentry',
    isActive: true,
    isDefault: true,
    isDirty: false,
    canvasState: { zoom: 1, panX: 0, panY: 0 },
    createdAt: now,
    updatedAt: now,
  },
  nodes: [],
  edges: [],
  agentInstances: instances,
  agentPrototypes: prototypes,
  llmConfigs: [],
  toolRuns: [],
  metadata: { userId: 'user-reentry', source: 'api', loadedAt: now, hasWorkflow: true },
};

const fulfillJson = (route: Route, status: number, body: unknown) =>
  route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
    headers: { ...corsHeadersFor(route) },
  });

async function installMocks(page: Page) {
  await page.route('**/api/**', async (route) => {
    if (await handleCorsPreflight(route)) return; // Lot L2 : preflight CORS credentialed
    const { pathname } = new URL(route.request().url());
    const method = route.request().method();
    if (pathname === '/api/auth/me' && method === 'GET') {
      // Lot L2 : session restaurée depuis le cookie HttpOnly (mock : session factice).
      return fulfillJson(route, 200, {
        user: { id: 'user-reentry', email: 'reentry@test.local', role: 'user' },
        // Lot R1 : couple cohérent sub === user.id
        accessToken: fakeAccessTokenFor('user-reentry'),
      });
    }
    if (pathname === '/api/user/workspace' && method === 'GET') return fulfillJson(route, 200, workspacePayload);
    if (pathname === '/api/workflows' && method === 'GET') {
      return fulfillJson(route, 200, {
        workflows: [
          {
            _id: workflowId,
            userId: 'user-reentry',
            name: 'Workflow reentry',
            isActive: true,
            isDefault: true,
            createdAt: now,
            updatedAt: now,
          },
        ],
      });
    }
    if (pathname === '/api/llm/get-all-api-keys') return fulfillJson(route, 410, { code: 'CREDENTIALS_ENDPOINT_REMOVED' });
    if (pathname === '/api/llm/credentials/status') return fulfillJson(route, 200, []);
    if (pathname === '/api/local-llm-profiles') return fulfillJson(route, 200, []);
    if (pathname === '/api/tools') return fulfillJson(route, 200, { items: [] });
    return fulfillJson(route, 200, {});
  });
}

async function snapshot(page: Page) {
  return page.evaluate(() => {
    const viewport = document.querySelector('.react-flow__viewport') as HTMLElement | null;
    const nodes = Array.from(document.querySelectorAll('.react-flow__node')).map((el) => {
      const rect = el.getBoundingClientRect();
      return { id: el.getAttribute('data-id'), x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width) };
    });
    const rectOf = (selector: string) => {
      const rect = document.querySelector(selector)?.getBoundingClientRect();
      return rect ? { x: Math.round(rect.x), y: Math.round(rect.y) } : null;
    };
    const scrolled = Array.from(document.querySelectorAll('*'))
      .filter((el) => (el as HTMLElement).scrollTop > 0 && !(el as HTMLElement).className?.toString().includes('overflow-y-auto'))
      .map((el) => `${el.tagName}.${(el as HTMLElement).className?.toString().slice(0, 40)}:${(el as HTMLElement).scrollTop}`);
    return {
      transform: viewport?.style.transform ?? null,
      nodes,
      minimap: rectOf('.workflow-minimap-fixed'),
      controls: rectOf('.workflow-controls-fixed'),
      scrolled,
    };
  });
}

async function waitForStableCanvas(page: Page) {
  await expect
    .poll(
      async () => {
        const current = await snapshot(page);
        await page.evaluate(
          () =>
            new Promise<void>((resolve) => {
              requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
            }),
        );
        return JSON.stringify(await snapshot(page)) === JSON.stringify(current);
      },
      { intervals: [50, 100, 200], timeout: 15_000 },
    )
    .toBe(true);
}

test('les nodes gardent la meme position apres navigation vers un autre ecran et retour sur la carte', async ({ page }) => {
  await installMocks(page);
  await page.goto('/');
  await page.waitForSelector('.react-flow__node', { timeout: 30_000 });
  await waitForStableCanvas(page);
  const before = await snapshot(page);
  console.debug('BEFORE', JSON.stringify(before));

  // ⭐ US-J7-13 : la barre de commandes V2 est montée sur la page carte (flux, pas overlay)
  await expect(page.getByTestId('workflow-toolbar')).toBeVisible();
  // QA 2026-12-30 : le nom du workflow courant n'est plus dans le sous-header —
  // asserté sur le bandeau global « Workflow Actuel » (présent sur toutes les pages).
  await expect(page.getByTestId('global-workflow-current-name')).toContainText('Workflow reentry');
  expect(before.nodes.length).toBe(3);
  expect(before.scrolled).toEqual([]);

  for (let i = 0; i < 2; i += 1) {
    await page.getByRole('button', { name: 'Phil' }).click();
    await page.getByRole('button', { name: 'Fonctions Personnalisées' }).click();
    await expect(page.getByRole('heading', { name: 'Fonctions Personnalisées' })).toBeVisible();
    await page.getByRole('button', { name: 'Bos' }).click();
    await page.getByRole('button', { name: 'Carte du workflow' }).click();
    await page.waitForSelector('.react-flow__node', { timeout: 30_000 });
    await waitForStableCanvas(page);
    const after = await snapshot(page);
    console.debug(`AFTER${i}`, JSON.stringify(after));

    // ⭐ US-J7-13 : toujours présent après re-entrée, positions viewport inchangées
    await expect(page.getByTestId('workflow-toolbar')).toBeVisible();
    await expect(page.getByTestId('global-workflow-current-name')).toContainText('Workflow reentry');
    expect(after.nodes).toEqual(before.nodes);
    expect(after.minimap).toEqual(before.minimap);
    expect(after.controls).toEqual(before.controls);
    expect(after.scrolled).toEqual([]);
    expect(after.transform).toBe(before.transform);
  }
});
