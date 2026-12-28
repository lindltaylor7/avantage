import { db } from '../db/connection.js';

/**
 * Servicio de acceso a datos para roles y permisos (herramientas internas
 * existentes o por desarrollarse, habilitables por rol).
 */
export class RoleService {
  async listRoles() {
    const roles = await db('roles').select('*').orderBy('id', 'asc');
    const rolePermissions = await db('role_permissions')
      .join('permissions', 'permissions.id', 'role_permissions.permission_id')
      .select('role_permissions.role_id', 'permissions.id', 'permissions.key', 'permissions.label');

    return roles.map(role => ({
      ...role,
      permissions: rolePermissions
        .filter(rp => rp.role_id === role.id)
        .map(rp => ({ id: rp.id, key: rp.key, label: rp.label }))
    }));
  }

  async getRoleById(id) {
    const roles = await this.listRoles();
    return roles.find(r => r.id === Number(id));
  }

  async createRole({ name, description, permissionIds = [] }) {
    const roleId = await db.transaction(async (trx) => {
      const [id] = await trx('roles').insert({ name, description: description || null });
      await this.#writePermissions(trx, id, permissionIds);
      return id;
    });
    return this.getRoleById(roleId);
  }

  /**
   * Reemplaza los permisos de un rol; `null` si el rol no existe. Borrar y
   * escribir van en una transacción con el rol bloqueado: sueltos, dos guardados
   * a la vez se mezclaban y un fallo a la mitad dejaba el rol sin permisos.
   */
  async setRolePermissions(roleId, permissionIds) {
    const found = await db.transaction(async (trx) => {
      const role = await trx('roles').where({ id: roleId }).forUpdate().first();
      if (!role) return false;
      await trx('role_permissions').where({ role_id: roleId }).del();
      await this.#writePermissions(trx, roleId, permissionIds);
      return true;
    });
    return found ? this.getRoleById(roleId) : null;
  }

  async #writePermissions(trx, roleId, permissionIds) {
    const ids = [...new Set(permissionIds.map(Number))];
    if (ids.length === 0) return;
    await trx('role_permissions').insert(ids.map((pid) => ({ role_id: roleId, permission_id: pid })));
  }

  async listPermissions() {
    return db('permissions').select('*').orderBy('id', 'asc');
  }

  async createPermission({ key, label }) {
    const [id] = await db('permissions').insert({ key, label });
    return db('permissions').where({ id }).first();
  }
}
