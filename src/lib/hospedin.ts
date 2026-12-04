export interface HospedinAvailability {
  date: string;
  availability: number;
}

export class HospedinApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: string,
  ) {
    super(message);
    this.name = 'HospedinApiError';
  }
}

/** Valores da Vercel às vezes chegam com um "\n" literal no fim. */
function readEnv(name: string) {
  return String(process.env[name] || '').replace(/\\n$/, '').trim();
}

/** Raiz da API, sem o sufixo de versão (aceita um HOSPEDIN_BASE_URL antigo, com /api/vN no fim). */
function apiRoot() {
  return (readEnv('HOSPEDIN_BASE_URL') || 'https://pms-api.hospedin.com').replace(/\/api\/v\d+\/?$/, '').replace(/\/$/, '');
}

/** A API recusa intervalos maiores: "Maximum range between check_in and check_out is 365 days". */
const AVAILABILITY_MAX_NIGHTS = 365;

function addDays(dateKey: string, days: number) {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// API v3 (Client ID + Client Secret, criados em Minha conta → Integrações).
// Documentação: https://pms.hospedin.com/api-docs/v3/swagger.yaml
// ---------------------------------------------------------------------------

type JsonApiResource<A> = { type: string; id: string; attributes: A };
type JsonApiDocument<A> = { data: JsonApiResource<A>; meta?: unknown };
type JsonApiCollection<A> = { data: Array<JsonApiResource<A>>; links?: { next?: string | null } };

export type HospedinBookingUnitInput = {
  place_id: number;
  status?: 'pre_reservation' | 'reservation' | 'blocked';
  adults?: number;
  children?: number;
  children_ages?: number[];
  exempt?: number;
  daily_cents?: number;
  total_daily_cents?: number;
  has_payment_coming_from_ota?: boolean;
};

export type HospedinBookingInput = {
  check_in: string;
  check_out: string;
  sale_channel_id?: number;
  guest_id?: number;
  note?: string;
  units: HospedinBookingUnitInput[];
};

export type HospedinPaymentInput = {
  payment_method: 'cash' | 'credit_card' | 'debit_card' | 'boleto' | 'deposit' | 'bank_transfer' | 'pix';
  account_transaction_id: number;
  transaction_category_id: number;
  price_cents: number;
  transaction_at: string;
  description?: string;
  note?: string;
  status?: boolean;
};

export type HospedinGuestInput = {
  name: string;
  email?: string;
  note?: string;
  ssn?: string;
  contact_attributes?: {
    ddi?: string;
    phone?: string;
    zip_code?: string;
    address?: string;
    number?: string;
    district?: string;
    city?: string;
    complement?: string;
    state?: string;
    country?: string;
  };
};

export type HospedinAccountSettings = {
  pricing_field?: 'daily_cents' | 'total_daily_cents';
  default_account_transaction_id?: number | null;
  default_reservation_transaction_category?: number | null;
};

export function isHospedinV3Configured() {
  return Boolean(readEnv('HOSPEDIN_CLIENT_ID') && readEnv('HOSPEDIN_CLIENT_SECRET'));
}

class HospedinV3Client {
  private token: { value: string; expiresAt: number } | null = null;
  private tokenPromise: Promise<string> | null = null;

  private get baseUrl() {
    return `${apiRoot()}/api/v3`;
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 60_000) return this.token.value;
    if (this.tokenPromise) return this.tokenPromise;

    this.tokenPromise = (async () => {
      const response = await fetch(`${this.baseUrl}/authentication/access_tokens`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/vnd.api+json' },
        body: JSON.stringify({ client_id: readEnv('HOSPEDIN_CLIENT_ID'), client_secret: readEnv('HOSPEDIN_CLIENT_SECRET') }),
        signal: AbortSignal.timeout(15_000),
      });
      const text = await response.text();
      if (!response.ok) {
        throw new HospedinApiError(`Hospedin v3 auth: ${response.status}`, response.status, text.slice(0, 500));
      }
      const meta = (JSON.parse(text) as { meta: { access_token: string; expires_in?: number } }).meta;
      this.token = { value: meta.access_token, expiresAt: Date.now() + Number(meta.expires_in || 3600) * 1000 };
      return meta.access_token;
    })();

    try {
      return await this.tokenPromise;
    } finally {
      this.tokenPromise = null;
    }
  }

  /** Chamada autenticada em `/api/v3/{path}`; renova o token uma vez em 401. */
  async request<T>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
    const send = async () =>
      fetch(`${this.baseUrl}/${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${await this.accessToken()}`,
          'Content-Type': 'application/json',
          Accept: 'application/vnd.api+json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });

    let response = await send();
    if (response.status === 401) {
      this.token = null;
      response = await send();
    }
    const text = await response.text();
    if (!response.ok) {
      throw new HospedinApiError(`Hospedin v3 ${method} ${path.split('?')[0]}: ${response.status}`, response.status, text.slice(0, 500));
    }
    return (text ? JSON.parse(text) : null) as T;
  }

  async getAccountSettings() {
    return (await this.request<JsonApiDocument<HospedinAccountSettings>>('GET', 'account/settings')).data.attributes;
  }

  /** UHs (quartos) de uma categoria, na ordem da API. */
  async listRoomIds(placeTypeId: number) {
    const ids: number[] = [];
    let path: string | null = 'rooms?page[size]=100';
    while (path) {
      const page: JsonApiCollection<{ place_type_id: number; status: boolean }> = await this.request('GET', path);
      for (const room of page.data) {
        if (room.attributes.place_type_id === placeTypeId && room.attributes.status !== false) ids.push(Number(room.id));
      }
      path = page.links?.next ? page.links.next.replace(/^.*\/api\/v3\//, '') : null;
    }
    return ids;
  }

  /**
   * Vagas livres por noite numa categoria (`place_type_id`), de `beginDate` a `endDate`, os dois
   * inclusive — é o que a sincronização de estoque lê.
   *
   * O `check_out` da API é a manhã seguinte à última noite. Como ela só aceita 365 dias por
   * chamada, janelas maiores são pedidas em pedaços e concatenadas.
   */
  async getAvailability(placeTypeId: string | number, beginDate: string, endDate: string): Promise<HospedinAvailability[]> {
    return this.fetchAvailability(`place_type_id=${placeTypeId}`, beginDate, endDate);
  }

  /** Mesma leitura, para uma UH (quarto) só: `availability` 1 = livre na noite, 0 = ocupada. */
  async getRoomAvailability(placeId: string | number, beginDate: string, endDate: string): Promise<HospedinAvailability[]> {
    return this.fetchAvailability(`place_id=${placeId}`, beginDate, endDate);
  }

  private async fetchAvailability(filter: string, beginDate: string, endDate: string): Promise<HospedinAvailability[]> {
    const nights: HospedinAvailability[] = [];
    let firstNight = beginDate;

    while (firstNight <= endDate) {
      const chunkLastNight = addDays(firstNight, AVAILABILITY_MAX_NIGHTS - 1);
      const lastNight = chunkLastNight < endDate ? chunkLastNight : endDate;
      const checkOut = addDays(lastNight, 1);
      const page = await this.request<JsonApiCollection<{ date: string; availability: number }>>(
        'GET',
        `availabilities?check_in=${firstNight}&check_out=${checkOut}&${filter}`,
      );

      for (const night of page.data) {
        nights.push({ date: night.attributes.date, availability: Number(night.attributes.availability) });
      }
      firstNight = checkOut;
    }

    return nights;
  }

  /** A UH está livre em todas as noites de [checkIn, checkOut)? */
  async isRoomFree(placeId: number, checkIn: string, checkOut: string) {
    const res = await this.request<JsonApiCollection<{ date: string; availability: number }>>(
      'GET',
      `availabilities?check_in=${checkIn}&check_out=${checkOut}&place_id=${placeId}`,
    );
    return res.data.length > 0 && res.data.every((night) => night.attributes.availability >= 1);
  }

  async createGuest(attributes: HospedinGuestInput) {
    const res = await this.request<JsonApiDocument<unknown>>('POST', 'guests', { data: { type: 'guests', attributes } });
    return Number(res.data.id);
  }

  async createBooking(attributes: HospedinBookingInput) {
    const res = await this.request<JsonApiDocument<{ units: Array<{ unit_id: number; place_id: number; place_type_id: number | null }> }>>(
      'POST',
      'bookings',
      { data: { type: 'reservations', attributes } },
    );
    return { id: res.data.id, units: res.data.attributes.units };
  }

  async cancelBooking(bookingId: string) {
    await this.request('POST', `bookings/${encodeURIComponent(bookingId)}/cancel?scope=all`);
  }

  async addPayment(bookingId: string, attributes: HospedinPaymentInput) {
    const res = await this.request<JsonApiDocument<unknown>>('POST', `bookings/${encodeURIComponent(bookingId)}/payments`, {
      data: { type: 'payments', attributes },
    });
    return res.data.id;
  }
}

export const hospedinV3 = new HospedinV3Client();
