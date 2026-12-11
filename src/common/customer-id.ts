import { BadRequestException, createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

export const CUSTOMER_ID_HEADER = 'x-customer-id';

/**
 * The signed-in customer, as asserted by the trusted backend that holds the API
 * key. The assistant's tools are scoped to this id.
 */
export const CustomerId = createParamDecorator((_: unknown, ctx: ExecutionContext): string => {
  const value = ctx.switchToHttp().getRequest<Request>().header(CUSTOMER_ID_HEADER);
  if (!value || !/^[A-Za-z0-9_-]{1,64}$/.test(value)) {
    throw new BadRequestException(`${CUSTOMER_ID_HEADER} header must be 1-64 letters, digits, _ or -`);
  }
  return value;
});
