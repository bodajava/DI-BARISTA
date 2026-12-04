import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { CouponDiscountType } from '../../common/enums';
import { CouponService } from './coupon.service';

/** A coupon row as Prisma returns it, valid right now unless a test changes it */
function couponRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'cpn_1',
    code: 'COFFEE20',
    discountType: CouponDiscountType.PERCENTAGE,
    discountValue: 20,
    minOrderAmountCents: 0,
    maxDiscountAmountCents: null,
    startDate: new Date(Date.now() - 60_000),
    endDate: new Date(Date.now() + 3_600_000),
    usageLimit: null,
    usedCount: 0,
    perCustomerLimit: null,
    allowedEmails: [] as string[],
    isActive: true,
    deletedAt: null,
    ...overrides,
  };
}

describe('CouponService', () => {
  const prisma = {
    coupon: { findFirst: jest.fn(), update: jest.fn() },
    couponUsage: { count: jest.fn(), findUnique: jest.fn(), create: jest.fn() },
    $executeRaw: jest.fn(),
  };
  const emailService = { sendMail: jest.fn().mockResolvedValue(true) };
  const audit = { log: jest.fn() };
  let service: CouponService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new CouponService(prisma as any, emailService as any, audit as any);
  });

  it('calculates a percentage discount and applies the cap', async () => {
    prisma.coupon.findFirst.mockResolvedValue(
      couponRow({ minOrderAmountCents: 20_000, maxDiscountAmountCents: 5_000 }),
    );
    const res = await service.validateAndCalculateDiscount({ code: ' coffee20 ', subTotalCents: 40_000 });
    // 20% of 400 EGP is 80 EGP, capped at 50 EGP
    expect(res.discountCents).toBe(5_000);
    expect(res.finalSubTotalCents).toBe(35_000);
    expect(prisma.coupon.findFirst).toHaveBeenCalledWith({ where: { code: 'COFFEE20', deletedAt: null } });
  });

  it('never discounts more than the order itself (fixed amount)', async () => {
    prisma.coupon.findFirst.mockResolvedValue(
      couponRow({ discountType: CouponDiscountType.FIXED_AMOUNT, discountValue: 50_000 }),
    );
    const res = await service.validateAndCalculateDiscount({ code: 'COFFEE20', subTotalCents: 12_000 });
    expect(res.discountCents).toBe(12_000);
    expect(res.finalSubTotalCents).toBe(0);
  });

  it('rejects unknown, inactive, expired, used-up and too-small orders', async () => {
    prisma.coupon.findFirst.mockResolvedValueOnce(null);
    await expect(service.validateAndCalculateDiscount({ code: 'X', subTotalCents: 1 })).rejects.toThrow(NotFoundException);

    prisma.coupon.findFirst.mockResolvedValueOnce(couponRow({ isActive: false }));
    await expect(service.validateAndCalculateDiscount({ code: 'X', subTotalCents: 1 })).rejects.toThrow(NotFoundException);

    prisma.coupon.findFirst.mockResolvedValueOnce(couponRow({ endDate: new Date(Date.now() - 1) }));
    await expect(service.validateAndCalculateDiscount({ code: 'X', subTotalCents: 1 })).rejects.toThrow(/expired/);

    prisma.coupon.findFirst.mockResolvedValueOnce(couponRow({ usageLimit: 3, usedCount: 3 }));
    await expect(service.validateAndCalculateDiscount({ code: 'X', subTotalCents: 1 })).rejects.toThrow(/used up/);

    prisma.coupon.findFirst.mockResolvedValueOnce(couponRow({ minOrderAmountCents: 20_000 }));
    await expect(service.validateAndCalculateDiscount({ code: 'X', subTotalCents: 19_999 })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('only lets the listed customers use a restricted code', async () => {
    const vip = couponRow({
      code: 'VIP50',
      discountType: CouponDiscountType.FIXED_AMOUNT,
      discountValue: 5_000,
      allowedEmails: ['vip@dibarista.com'],
    });
    prisma.coupon.findFirst.mockResolvedValue(vip);

    await expect(
      service.validateAndCalculateDiscount({ code: 'VIP50', subTotalCents: 30_000, email: 'other@dibarista.com' }),
    ).rejects.toThrow(ForbiddenException);

    const ok = await service.validateAndCalculateDiscount({
      code: 'VIP50',
      subTotalCents: 30_000,
      email: 'VIP@dibarista.com',
    });
    expect(ok.discountCents).toBe(5_000);
  });

  it('stops a customer who reached the per-customer limit', async () => {
    prisma.coupon.findFirst.mockResolvedValue(couponRow({ perCustomerLimit: 1 }));
    prisma.couponUsage.count.mockResolvedValue(1);
    await expect(
      service.validateAndCalculateDiscount({ code: 'COFFEE20', subTotalCents: 30_000, email: 'a@b.com' }),
    ).rejects.toThrow(/already used/);
  });

  it('claims a use once per order and refuses when the limit was reached meanwhile', async () => {
    prisma.coupon.findFirst.mockResolvedValue(couponRow({ usageLimit: 1 }));

    // already counted for this order: no second claim
    prisma.couponUsage.findUnique.mockResolvedValueOnce({ id: 'u1' });
    await expect(service.claimUsage(prisma as any, 'coffee20', 'order_1', 'a@b.com')).resolves.toBe(true);
    expect(prisma.$executeRaw).not.toHaveBeenCalled();

    // the atomic UPDATE found no room left
    prisma.couponUsage.findUnique.mockResolvedValueOnce(null);
    prisma.$executeRaw.mockResolvedValueOnce(0);
    await expect(service.claimUsage(prisma as any, 'coffee20', 'order_2', 'a@b.com')).resolves.toBe(false);
    expect(prisma.couponUsage.create).not.toHaveBeenCalled();

    // room left: counted and recorded
    prisma.couponUsage.findUnique.mockResolvedValueOnce(null);
    prisma.$executeRaw.mockResolvedValueOnce(1);
    await expect(service.claimUsage(prisma as any, 'coffee20', 'order_3', ' A@B.com ')).resolves.toBe(true);
    expect(prisma.couponUsage.create).toHaveBeenCalledWith({
      data: { couponId: 'cpn_1', orderId: 'order_3', email: 'a@b.com' },
    });
  });

  it('emails the code to a list and can restrict it to those people', async () => {
    prisma.coupon.findFirst.mockResolvedValue(couponRow());

    const result = await service.sendCouponToBuyers({
      code: 'COFFEE20',
      emails: ['Buyer1@example.com', 'buyer2@example.com', 'buyer1@example.com'],
      restrictToRecipients: true,
    } as any);

    expect(result.totalTargeted).toBe(2);
    expect(prisma.coupon.update).toHaveBeenCalledWith({
      where: { id: 'cpn_1' },
      data: { allowedEmails: ['buyer1@example.com', 'buyer2@example.com'] },
    });
    // the emails go out in the background
    await new Promise((r) => setImmediate(r));
    expect(emailService.sendMail).toHaveBeenCalledTimes(2);
  });
});
