﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
} from 'typeorm';
import { UserEntity } from '../../../database/entities/user.entity';

@Entity('account_groups')
export class AccountGroupEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar' })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({ name: 'created_by', type: 'varchar', nullable: true })
  createdBy: string;

  @ManyToOne(() => UserEntity)
  creator: UserEntity;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
