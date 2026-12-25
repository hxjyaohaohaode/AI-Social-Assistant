import { IsArray, IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class AssignRolesDto {
  @ApiProperty({ description: '角色ID列表', type: [String] })
  @IsArray()
  @IsString({ each: true })
  roleIds: string[];
}
