/**
 * US-J9-25 (audit externe J10 2026-12-08) — le chat canvas transmet `agentInstanceId`
 * au proxy afin que les plafonds par instance (US-J9-16 : `maxCostUsd` / `maxTokens`)
 * soient appliqués depuis l'UI. L'id n'est transmis que s'il est un ObjectId Mongo
 * valide (24 hex) — sinon le proxy dégraderait en fail-open silencieux.
 */
import { LLMProvider } from '../../types';

const streamChatMock = jest.fn();

jest.mock('../../services/llmProxyClient', () => ({
  ...jest.requireActual('../../services/llmProxyClient'),
  streamChat: (...args: unknown[]) => streamChatMock(...args),
}));

jest.mock('../../utils/authSessionService', () => ({
  readStoredAuthDataForSession: jest.fn(() => null),
  ensureFreshAccessToken: jest.fn(async () => undefined),
}));

import { generateContentStream } from '../../services/llmService';

async function drain(gen: AsyncIterable<unknown>): Promise<void> {
  for await (const _ of gen) {
    void _;
  }
}

describe('generateContentStream — agentInstanceId (US-J9-25)', () => {
  beforeEach(() => {
    streamChatMock.mockReset();
    streamChatMock.mockResolvedValue({
      stream: (async function* () {
        /* zéro chunk */
      })(),
      abort: jest.fn(),
    });
  });

  it('transmet un agentInstanceId ObjectId valide dans la requête proxy', async () => {
    const id = '0123456789abcdef01234567';
    await drain(
      generateContentStream(LLMProvider.OpenAI, '', 'gpt-4o', 'sys', [], undefined, undefined, '', undefined, 'token', undefined, id),
    );
    expect(streamChatMock).toHaveBeenCalledTimes(1);
    const [request] = streamChatMock.mock.calls[0] as [{ agentInstanceId?: string }];
    expect(request.agentInstanceId).toBe(id);
  });

  it('omet agentInstanceId si absent ou non-ObjectId (garde fail-open propre)', async () => {
    for (const bad of [undefined, 'node-123', 'not-an-object-id']) {
      streamChatMock.mockClear();
      await drain(
        generateContentStream(
          LLMProvider.OpenAI,
          '',
          'gpt-4o',
          'sys',
          [],
          undefined,
          undefined,
          '',
          undefined,
          'token',
          undefined,
          bad as string | undefined,
        ),
      );
      expect(streamChatMock).toHaveBeenCalledTimes(1);
      const [request] = streamChatMock.mock.calls[0] as [{ agentInstanceId?: string }];
      expect(request.agentInstanceId).toBeUndefined();
    }
  });
});
