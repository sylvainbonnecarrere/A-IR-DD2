import mongoose from 'mongoose';
import type { IAgentInstance } from '../../models/AgentInstance.model';
import type { IWorkflowNodeV2 } from '../../models/WorkflowNodeV2.model';
import type { IAgentJournal } from '../../models/AgentJournal.model';
import { IWorkflowRepository } from '../../repositories/IWorkflowRepository';
import type { PersistenceConfig, CreateInstanceRequestBody } from '../../types/persistence';
import { DEFAULT_PERSISTENCE_CONFIG, normalizePersistenceConfigForPersistence } from '../../types/persistence';

export interface CreateWorkflowInstanceInput {
  workflowId: string;
  userId: string;
  body: CreateInstanceRequestBody;
}

export type CreateWorkflowInstanceResult =
  | {
      kind: 'created';
      instance: IAgentInstance;
      node: IWorkflowNodeV2;
      journal: IAgentJournal;
    }
  | {
      kind: 'not_found';
    };

export class CreateWorkflowInstanceUseCase {
  constructor(
    private readonly workflowRepository: IWorkflowRepository,
    private readonly agentInstanceModel: {
      create: (documents: Array<Partial<IAgentInstance>>, options?: { session?: mongoose.ClientSession }) => Promise<IAgentInstance[]>;
    },
    private readonly workflowNodeModel: {
      create: (documents: Array<Partial<IWorkflowNodeV2>>, options?: { session?: mongoose.ClientSession }) => Promise<IWorkflowNodeV2[]>;
    },
    private readonly agentJournalModel: {
      create: (documents: Array<Partial<IAgentJournal>>, options?: { session?: mongoose.ClientSession }) => Promise<IAgentJournal[]>;
    },
  ) {}

  async execute(input: CreateWorkflowInstanceInput, session?: mongoose.ClientSession): Promise<CreateWorkflowInstanceResult> {
    const workflow = await this.workflowRepository.findOwnedById(input.workflowId, input.userId);
    if (!workflow) {
      return { kind: 'not_found' };
    }

    const { agentConfig, persistenceOptions, position } = input.body;
    const config = agentConfig.configuration;
    const persistenceConfig: PersistenceConfig = {
      ...normalizePersistenceConfigForPersistence({
        ...DEFAULT_PERSISTENCE_CONFIG,
        ...persistenceOptions,
      }),
    };

    const instanceData = {
      workflowId: new mongoose.Types.ObjectId(input.workflowId),
      userId: new mongoose.Types.ObjectId(input.userId),
      prototypeId: agentConfig.prototypeId ? new mongoose.Types.ObjectId(agentConfig.prototypeId) : undefined,
      // US-J10-26 (insight-27 A2) : prototypeVersion résolu côté controller
      // (depuis le prototype si absent du body) — requis par buildAgentNode
      // pour inclure le nœud dans le snapshot de run/release.
      prototypeVersion: agentConfig.prototypeVersion,
      executionId: `exec-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`,
      name: agentConfig.name,
      role: agentConfig.role,
      robotId: agentConfig.robotId,
      llmProvider: config.llmProvider || 'openai',
      llmModel: config.llmModel || 'gpt-4',
      systemPrompt: config.systemPrompt || '',
      // tools inline legacy conservés en rétrocompat (schema non strict) ; le typage fort du champ est ObjectId[]
      tools: (config.tools || []) as unknown as mongoose.Types.ObjectId[],
      capabilities: [],
      outputConfig: config.outputConfig,
      historyConfig: config.historyConfig,
      position,
      isMinimized: false,
      isMaximized: false,
      zIndex: 0,
      content: [],
      metrics: {
        executionCount: 0,
        totalTokensUsed: 0,
        averageResponseTime: 0,
        lastExecutionTime: new Date(),
        errorCount: 0,
      },
      status: 'running' as const,
      persistenceConfig,
    };

    const [instance] = await this.agentInstanceModel.create(
      [instanceData as unknown as Partial<IAgentInstance>],
      session ? { session } : undefined,
    );

    const nodeData = {
      workflowId: new mongoose.Types.ObjectId(input.workflowId),
      ownerId: new mongoose.Types.ObjectId(input.userId),
      instanceId: instance._id,
      nodeType: 'agent' as const,
      position,
      uiConfig: {
        label: agentConfig.name,
        expanded: true,
      },
    };

    const [node] = await this.workflowNodeModel.create(
      [nodeData as unknown as Partial<IWorkflowNodeV2>],
      session ? { session } : undefined,
    );

    const [journal] = await this.agentJournalModel.create(
      [
        {
          agentInstanceId: instance._id,
          workflowId: new mongoose.Types.ObjectId(input.workflowId),
          type: 'system',
          severity: 'info',
          payload: {
            event: 'instance_created',
            details: {
              name: instance.name,
              role: instance.role,
              nodeId: node._id.toString(),
            },
            triggeredBy: input.userId,
          },
          timestamp: new Date(),
        },
      ],
      session ? { session } : undefined,
    );

    return {
      kind: 'created',
      instance,
      node,
      journal,
    };
  }
}
