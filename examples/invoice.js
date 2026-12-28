export const invoice = {
  invoiceType: 'Sale Invoice',
  invoiceDate: '2026-12-28',
  sellerNTNCNIC: '1234567',
  buyerNTNCNIC: '7654321',
  buyerBusinessName: 'Test Buyer',
  items: [{ hsCode: '0101.2100', rate: '18%', quantity: 2, valueSalesExcludingST: 1000, salesTaxApplicable: 180 }]
}

export async function post(body) {
  const response = await fetch(`${process.env.FBR_BASE_URL}/di_data/v1/di/postinvoicedata`, {
    method: 'POST',
    headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(1500)
  })
  if (response.status >= 500) throw new Error(`HTTP ${response.status}`)
  return response.json()
}
