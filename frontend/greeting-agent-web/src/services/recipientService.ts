import { projectApi as api } from './projectApi';
import type {
  ImportResult,
  RecipientInput,
  RecipientGroup,
  RecipientsResponse,
} from '../models/recipients';

export const recipientService = {
  list(
    page: number,
    pageSize: number,
    q = '',
    groupId: string | null = null
  ): Promise<RecipientsResponse> {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
    });
    if (q) params.set('q', q);
    if (groupId) params.set('groupId', groupId);
    return api.get<RecipientsResponse>(`/recipients?${params}`);
  },

  create(input: RecipientInput): Promise<{ id: string }> {
    return api.post<{ id: string }, RecipientInput>('/recipients', input);
  },

  update(id: string, input: RecipientInput): Promise<void> {
    return api.put<void, RecipientInput>(`/recipients/${id}`, input);
  },

  remove(id: string): Promise<void> {
    return api.delete<void>(`/recipients/${id}`);
  },

  importCsv(
    csv: string,
    consentConfirmed: boolean,
    groupId: string | null
  ): Promise<ImportResult> {
    return api.post<
      ImportResult,
      { csv: string; consentConfirmed: boolean; groupId: string | null }
    >('/recipients/import', { csv, consentConfirmed, groupId });
  },

  listGroups(): Promise<{ groups: RecipientGroup[] }> {
    return api.get<{ groups: RecipientGroup[] }>('/groups');
  },

  createGroup(name: string): Promise<RecipientGroup> {
    return api.post<RecipientGroup, { name: string }>('/groups', { name });
  },

  renameGroup(id: string, name: string): Promise<void> {
    return api.put<void, { name: string }>(`/groups/${id}`, { name });
  },

  addAllToGroup(
    groupId: string, q: string, sourceGroupId: string | null
  ): Promise<{ added: number }> {
    return api.post<{ added: number }, { all: true; q: string; sourceGroupId: string | null }>(
      `/groups/${groupId}/members`, { all: true, q, sourceGroupId }
    );
  },

  deleteGroup(id: string): Promise<void> {
    return api.delete<void>(`/groups/${id}`);
  },

  addToGroup(groupId: string, recipientIds: string[]): Promise<{ added: number }> {
    return api.post<{ added: number }, { recipientIds: string[] }>(
      `/groups/${groupId}/members`,
      { recipientIds }
    );
  },

  removeFromGroup(groupId: string, recipientId: string): Promise<void> {
    return api.delete<void>(`/groups/${groupId}/members/${recipientId}`);
  },
};
