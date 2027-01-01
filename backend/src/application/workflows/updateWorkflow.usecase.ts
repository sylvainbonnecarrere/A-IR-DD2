import { IWorkflow } from '../../models/Workflow.model';
import { IUserRepository } from '../../repositories/IUserRepository';
import { IWorkflowRepository } from '../../repositories/IWorkflowRepository';
import { WorkflowValidator } from '../../validators/workflow-validator';

export interface UpdateWorkflowInput {
  workflowId: string;
  userId: string;
  updates: {
    name?: string;
    description?: string;
    isActive?: boolean;
    isDefault?: boolean;
  };
}

export class UpdateWorkflowUseCase {
  constructor(
    private readonly workflowRepository: IWorkflowRepository,
    private readonly userRepository: IUserRepository,
    // H6(c) R2 (PR #213, amendement validé @02) : validateur REQUIS — le chemin
    // `isActive: true` applique toujours la validation d'activation (garde-fous
    // web_fetch inclus), jamais un contournement par use case sans validateur.
    private readonly workflowValidator: WorkflowValidator,
  ) {}

  async execute(input: UpdateWorkflowInput): Promise<IWorkflow | null> {
    const workflow = await this.workflowRepository.findOwnedById(input.workflowId, input.userId);
    if (!workflow) {
      return null;
    }

    if (input.updates.isActive === true) {
      await this.workflowValidator.selfHealStaleAgentReferences(input.workflowId, input.userId);
      this.workflowValidator.assertCanActivate(await this.workflowValidator.validateActivation(input.workflowId, input.userId));

      await this.workflowRepository.deactivateOthers(input.userId, input.workflowId);
      await this.userRepository.setLastActiveWorkflow(input.userId, input.workflowId);
    }

    if (input.updates.isDefault === true) {
      await this.workflowRepository.unsetDefaultForOthers(input.userId, input.workflowId);
      await this.userRepository.setDefaultWorkflow(input.userId, input.workflowId);
    }

    return this.workflowRepository.update(input.workflowId, {
      ...input.updates,
      lastSavedAt: new Date(),
      isDirty: false,
    } as Partial<IWorkflow>);
  }
}
