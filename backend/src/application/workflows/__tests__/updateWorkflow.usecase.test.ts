import { UpdateWorkflowUseCase } from '../updateWorkflow.usecase';
import { IWorkflowRepository } from '../../../repositories/IWorkflowRepository';
import type { IWorkflow } from '../../../models/Workflow.model';
import type { IUser } from '../../../models/User.model';
import { IUserRepository } from '../../../repositories/IUserRepository';

import { WorkflowValidator } from '../../../validators/workflow-validator';

describe('UpdateWorkflowUseCase', () => {
  // H6(c) R2 (PR #213) : le validateur est REQUIS — le test l'injecte systématiquement.
  const workflowValidator = {
    selfHealStaleAgentReferences: jest.fn().mockResolvedValue({ removedNodeCount: 0, removedEdgeCount: 0 }),
    validateActivation: jest.fn().mockResolvedValue({ valid: true, issues: [] }),
    assertCanActivate: jest.fn(),
  } as unknown as jest.Mocked<WorkflowValidator>;

  const workflowRepository = {
    findOwnedById: jest.fn(),
    deactivateOthers: jest.fn(),
    unsetDefaultForOthers: jest.fn(),
    update: jest.fn(),
  } as unknown as jest.Mocked<IWorkflowRepository>;
  const userRepository = {
    setDefaultWorkflow: jest.fn(),
    setLastActiveWorkflow: jest.fn(),
  } as unknown as jest.Mocked<IUserRepository>;

  beforeEach(() => {
    jest.clearAllMocks();
    workflowValidator.validateActivation.mockResolvedValue({ valid: true, issues: [] });
  });

  it('updates a workflow and deactivates others when activating it', async () => {
    const useCase = new UpdateWorkflowUseCase(workflowRepository, userRepository, workflowValidator);
    const workflow = { _id: { toString: () => 'wf-1' } };
    const updatedWorkflow = { _id: 'wf-1', isActive: true };

    workflowRepository.findOwnedById.mockResolvedValue(workflow as unknown as IWorkflow);
    workflowRepository.deactivateOthers.mockResolvedValue(1);
    userRepository.setLastActiveWorkflow.mockResolvedValue({} as unknown as IUser);
    workflowRepository.update.mockResolvedValue(updatedWorkflow as unknown as IWorkflow);

    const result = await useCase.execute({
      workflowId: 'wf-1',
      userId: 'user-1',
      updates: { isActive: true, name: 'Updated' },
    });

    // R2 : validateur requis → le chemin isActive applique TOUJOURS la validation d'activation
    expect(workflowValidator.selfHealStaleAgentReferences).toHaveBeenCalledWith('wf-1', 'user-1');
    expect(workflowValidator.validateActivation).toHaveBeenCalledWith('wf-1', 'user-1');
    expect(workflowValidator.assertCanActivate).toHaveBeenCalledWith({ valid: true, issues: [] });
    expect(workflowRepository.deactivateOthers).toHaveBeenCalledWith('user-1', 'wf-1');
    expect(userRepository.setLastActiveWorkflow).toHaveBeenCalledWith('user-1', 'wf-1');
    expect(workflowRepository.update).toHaveBeenCalledWith(
      'wf-1',
      expect.objectContaining({ isActive: true, name: 'Updated', isDirty: false, lastSavedAt: expect.any(Date) }),
    );
    expect(result).toBe(updatedWorkflow);
  });

  it('syncs default workflow pointers when setting a workflow as default', async () => {
    const useCase = new UpdateWorkflowUseCase(workflowRepository, userRepository, workflowValidator);
    workflowRepository.findOwnedById.mockResolvedValue({ _id: 'wf-1' } as unknown as IWorkflow);
    workflowRepository.unsetDefaultForOthers.mockResolvedValue(1);
    userRepository.setDefaultWorkflow.mockResolvedValue({} as unknown as IUser);
    workflowRepository.update.mockResolvedValue({ _id: 'wf-1', isDefault: true } as unknown as IWorkflow);

    await useCase.execute({
      workflowId: 'wf-1',
      userId: 'user-1',
      updates: { isDefault: true },
    });

    expect(workflowRepository.unsetDefaultForOthers).toHaveBeenCalledWith('user-1', 'wf-1');
    expect(userRepository.setDefaultWorkflow).toHaveBeenCalledWith('user-1', 'wf-1');
  });

  it('R2 — isActive:true avec garde-fous web_fetch manquants → assertCanActivate lève, aucune écriture', async () => {
    const useCase = new UpdateWorkflowUseCase(workflowRepository, userRepository, workflowValidator);
    const guardrailIssues = [
      {
        code: 'WEB_FETCH_GUARDRAILS_MISSING',
        message: 'garde-fous manquants',
        details: { instanceId: 'inst-1', instanceName: 'Agent web' },
      },
    ];
    workflowRepository.findOwnedById.mockResolvedValue({ _id: 'wf-1' } as unknown as IWorkflow);
    workflowValidator.validateActivation.mockResolvedValue({ valid: false, issues: guardrailIssues as never });
    workflowValidator.assertCanActivate.mockImplementation((result: { valid: boolean; issues: unknown[] }) => {
      if (!result.valid) {
        const err = new Error('Workflow IR validation failed') as Error & { issues: unknown[] };
        err.name = 'WorkflowValidationError';
        err.issues = result.issues;
        throw err;
      }
    });

    await expect(useCase.execute({ workflowId: 'wf-1', userId: 'user-1', updates: { isActive: true } })).rejects.toMatchObject({
      name: 'WorkflowValidationError',
      issues: guardrailIssues,
    });
    expect(workflowRepository.update).not.toHaveBeenCalled();
    expect(workflowRepository.deactivateOthers).not.toHaveBeenCalled();
  });

  it('returns null when the workflow is not owned by the user', async () => {
    const useCase = new UpdateWorkflowUseCase(workflowRepository, userRepository, workflowValidator);
    workflowRepository.findOwnedById.mockResolvedValue(null);

    const result = await useCase.execute({
      workflowId: 'wf-1',
      userId: 'user-1',
      updates: { name: 'Ignored' },
    });

    expect(result).toBeNull();
    expect(workflowRepository.update).not.toHaveBeenCalled();
  });
});
