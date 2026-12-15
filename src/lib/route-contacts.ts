/**
 * Admin-Only Route Contacts Encryption Server Functions
 *
 * Encrypts parishioner phone numbers on the server (AES-256-GCM) before storing
 * alongside public route metadata, and decrypts them only for verified /secru admins.
 */

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const ContactsMapSchema = z.record(
  z.string().max(64),
  z.record(z.string().max(64), z.string().max(32)),
);

export type RouteContactsMap = z.infer<typeof ContactsMapSchema>;

export const encryptRouteContactsServerFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => {
    const parsed = z.object({ contacts: ContactsMapSchema }).safeParse(d);
    if (!parsed.success) {
      throw new Error("Invalid contacts payload");
    }
    return parsed.data;
  })
  .handler(async ({ data }): Promise<{ sealed: string }> => {
    const { requireAdminSession } = await import("./session.server");
    const session = requireAdminSession("encrypt_route_contacts");
    if (!session) {
      throw new Error("Admin session required");
    }
    const { sealAdminData } = await import("./session.server");
    return { sealed: sealAdminData(JSON.stringify(data.contacts)) };
  });

export const decryptRouteContactsServerFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => {
    const parsed = z.object({ sealed: z.string().min(1).max(200_000) }).safeParse(d);
    if (!parsed.success) {
      throw new Error("Invalid sealed contacts payload");
    }
    return parsed.data;
  })
  .handler(async ({ data }): Promise<{ contacts: RouteContactsMap }> => {
    const { requireAdminSession, unsealAdminData } = await import("./session.server");
    const session = requireAdminSession("decrypt_route_contacts");
    if (!session) {
      return { contacts: {} };
    }
    const plain = unsealAdminData(data.sealed);
    if (!plain) {
      return { contacts: {} };
    }
    try {
      const parsed = ContactsMapSchema.safeParse(JSON.parse(plain));
      return { contacts: parsed.success ? parsed.data : {} };
    } catch {
      return { contacts: {} };
    }
  });
