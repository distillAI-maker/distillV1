import { afterEach, describe, expect, it, vi } from 'vitest';

const getUser = vi.fn();
const signOutAuth = vi.fn();
vi.mock('../../../lib/env', () => ({ supabaseConfigured: true }));
vi.mock('../../../lib/supabase/server', () => ({ supabaseServer: async () => ({ auth: { getUser, signOut: signOutAuth } }) }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
const deleteAccount = vi.fn();
const deleteDeps = vi.fn();
vi.mock('../../../src/server/delete-account', () => ({
  deleteAccount: (...a: unknown[]) => deleteAccount(...a),
  deleteDeps: () => deleteDeps(),
}));
const { deleteEverything } = await import('./actions');

afterEach(() => vi.clearAllMocks());

describe('Delete everything, from Settings', () => {
  it('deletes the signed-in account and signs out', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'u1', email: 'a@b.co' } } });
    deleteDeps.mockReturnValue({ db: {}, admin: {} });
    expect(await deleteEverything()).toEqual({ status: 'deleted' });
    expect(deleteAccount).toHaveBeenCalledWith({ id: 'u1', email: 'a@b.co' }, { db: {}, admin: {} });
    expect(signOutAuth).toHaveBeenCalled();
  });
  it('fails without signing out when a server setting is missing, and says which in the logs', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    getUser.mockResolvedValue({ data: { user: { id: 'u1', email: 'a@b.co' } } });
    deleteDeps.mockReturnValue({ missing: ['SUPABASE_SERVICE_ROLE_KEY'] });
    expect(await deleteEverything()).toEqual({ status: 'failed' });
    expect(deleteAccount).not.toHaveBeenCalled();
    expect(signOutAuth).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith('delete everything: missing server settings', 'SUPABASE_SERVICE_ROLE_KEY');
    log.mockRestore();
  });
  it('has nothing to delete when nobody is signed in', async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    expect(await deleteEverything()).toEqual({ status: 'nothing' });
    expect(deleteDeps).not.toHaveBeenCalled();
  });
});
