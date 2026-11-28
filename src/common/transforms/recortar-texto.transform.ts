import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export function RecortarTexto(): PropertyDecorator {
  return Transform(({ value }) => typeof value === 'string' ? value.trim() : value);
}

export function TextoObligatorio(maximo: number): PropertyDecorator {
  return applyDecorators(RecortarTexto(), IsString(), IsNotEmpty(), MaxLength(maximo));
}
