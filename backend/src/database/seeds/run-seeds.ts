import { DataSource } from 'typeorm';
import { seedRoles } from './roles.seed';
import { seedAdminUser } from './admin-user.seed';

export const runSeeds = async (dataSource: DataSource): Promise<void> => {
  await seedRoles(dataSource);
  await seedAdminUser(dataSource);
};
