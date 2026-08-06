import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { SANDBOX_DATASET, hoursAgo } from "../lib/sandbox-dataset";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL n’est pas configurée — seed ignoré.");
  process.exit(1);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

async function seedOffers() {
  for (const offer of SANDBOX_DATASET.offerCatalog) {
    const data = {
      title: offer.title,
      description: offer.description,
      price: offer.price,
      priceAmount: offer.priceAmount ?? null,
      color: offer.color,
      category: offer.category,
      segments: offer.segments,
      active: true,
    };
    await prisma.offerCatalog.upsert({ where: { id: offer.id }, update: data, create: { id: offer.id, ...data } });
  }
  console.log(`Catalogue d’offres : ${SANDBOX_DATASET.offerCatalog.length} entrées`);
}

async function seedAccounts() {
  for (const seed of SANDBOX_DATASET.accounts) {
    const user = await prisma.user.upsert({
      where: { phone: seed.phone },
      update: { displayName: seed.displayName, locale: seed.locale, role: seed.role, preferredChannel: seed.preferredChannel },
      create: {
        id: seed.id,
        phone: seed.phone,
        displayName: seed.displayName,
        locale: seed.locale,
        role: seed.role,
        preferredChannel: seed.preferredChannel,
      },
    });

    const wallet = {
      balance: seed.wallet.balance,
      currency: SANDBOX_DATASET.currency,
      pinStatus: seed.wallet.pinStatus,
      pinAttemptsLeft: seed.wallet.pinAttemptsLeft,
      simStatus: seed.wallet.simStatus,
      pukLocked: seed.wallet.pukLocked,
      segment: seed.wallet.segment,
      avgMonthlySpend: seed.wallet.avgMonthlySpend,
      txPerWeek: seed.wallet.txPerWeek,
    };
    await prisma.sandboxAccount.upsert({
      where: { userId: user.id },
      update: wallet,
      create: { userId: user.id, ...wallet },
    });

    for (const tx of seed.transactions) {
      const data = {
        type: tx.type,
        direction: tx.direction,
        status: "COMPLETED" as const,
        amount: tx.amount,
        currency: SANDBOX_DATASET.currency,
        label: tx.label,
        category: tx.category,
        recipient: tx.recipient ?? null,
        provider: tx.provider ?? null,
        createdAt: hoursAgo(tx.ageHours),
        userId: user.id,
      };
      await prisma.transaction.upsert({
        where: { idempotencyKey: `seed:${tx.reference}` },
        update: data,
        create: { reference: tx.reference, idempotencyKey: `seed:${tx.reference}`, ...data },
      });
    }

    await prisma.notification.deleteMany({ where: { userId: user.id, type: { in: seed.notifications.map((n) => n.type) } } });
    for (const notification of seed.notifications) {
      await prisma.notification.create({
        data: {
          type: notification.type,
          title: notification.title,
          body: notification.body,
          link: notification.link ?? null,
          severity: notification.severity,
          readAt: notification.read ? hoursAgo(notification.ageHours - 1) : null,
          createdAt: hoursAgo(notification.ageHours),
          userId: user.id,
        },
      });
    }

    for (const ticket of seed.tickets) {
      const record = await prisma.ticket.upsert({
        where: { reference: ticket.reference },
        update: { status: ticket.status as never, summary: ticket.summary ?? null },
        create: {
          reference: ticket.reference,
          category: ticket.category,
          description: ticket.description,
          summary: ticket.summary ?? null,
          status: ticket.status as never,
          channel: ticket.channel,
          createdAt: hoursAgo(ticket.ageHours),
          userId: user.id,
        },
      });
      await prisma.ticketEvent.deleteMany({ where: { ticketId: record.id } });
      for (const event of ticket.events) {
        await prisma.ticketEvent.create({
          data: {
            ticketId: record.id,
            status: event.status as never,
            note: event.note,
            author: event.author,
            createdAt: hoursAgo(event.ageHours),
          },
        });
      }
    }

    if (seed.kyc) {
      const application = await prisma.kycApplication.upsert({
        where: { reference: seed.kyc.reference },
        update: { status: seed.kyc.status as never, confidence: seed.kyc.confidence },
        create: {
          reference: seed.kyc.reference,
          documentType: seed.kyc.documentType,
          status: seed.kyc.status as never,
          confidence: seed.kyc.confidence,
          createdAt: hoursAgo(seed.kyc.ageHours),
          userId: user.id,
        },
      });
      await prisma.kycEvent.deleteMany({ where: { applicationId: application.id } });
      for (const event of seed.kyc.events) {
        await prisma.kycEvent.create({
          data: {
            applicationId: application.id,
            status: event.status as never,
            note: event.note,
            createdAt: hoursAgo(event.ageHours),
          },
        });
      }
    }

    console.log(`Compte démonstration : ${seed.displayName} (${seed.phone})`);
  }
}

async function main() {
  await seedOffers();
  await seedAccounts();
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
