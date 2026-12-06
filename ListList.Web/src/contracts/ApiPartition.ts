import { ApiNode } from '.';
import { ApiShareLink } from './ApiShareLink';

export interface ApiPartition {
  id: string;
  token?: string;
  order: number;
  checklist: boolean;
  complete: boolean;
  owned: boolean;
  readonly: boolean;
  label: string;
  description: string;
  nodes: ApiNode[];
  shareLinks: ApiShareLink[];
}
