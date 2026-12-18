import { IWorkflow } from '../../models/Workflow.model';
import { IUserRepository } from '../../repositories/IUserRepository';
import { IWorkflowRepository } from '../../repositories/IWorkflowRepository';
import { WorkflowValidator } from '../../validators/workflow-validator';

export interface SelectWorkflowInput {
  workflowId: string;
  userId: string;
}

export class SelectWorkflowUseCase {
  constructor(
    private readonly workflowRepository: IWorkflowRepository,
    private readonly userRepository: IUserRepository,
    private readonly workflowValidator?: WorkflowValidator,
  ) {}

  async execute(input: SelectWorkflowInput): Promise<IWorkflow | null> {
    const workflow = await this.workflowRepository.findOwnedById(input.workflowId, input.userId);
    if (!workflow) {
      return null;
    }

    if (this.workflowValidator) {
      // QA 2026-12-18 : la SÉLECTION (isActive = sélection UI, décision EZIM) ne doit PAS
      // être bloquée par la validation d'activation (garde-fous web_fetch, graphe publiable) :
      // un utilisateur doit toujours pouvoir choisir un autre de ses workflows depuis
      // « Gérer vos workflows » (sinon POST /:id/select → 422 et l'UI casse). Les gardes de
      // déploiement vivent dans les routes j10 deployments (activate/swap → 422 RUNTIME_NOT_WIRED…).
      // On conserve seulement l'auto-réparation des références d'agents périmées.
      await this.workflowValidator.selfHealStaleAgentReferences(input.workflowId, input.userId);
    }

    await this.workflowRepository.deactivateOthers(input.userId, input.workflowId);
    await this.workflowRepository.unsetDefaultForOthers(input.userId, input.workflowId);

    const updatedWorkflow = await this.workflowRepository.update(input.workflowId, {
      isActive: true,
      isDefault: true,
      lastSavedAt: new Date(),
    } as Partial<IWorkflow>);

    if (!updatedWorkflow) {
      return null;
    }

    await this.userRepository.setDefaultWorkflow(input.userId, input.workflowId);
    return updatedWorkflow;
  }
}
