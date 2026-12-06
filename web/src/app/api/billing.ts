import axios from 'axios'
import { configs } from '../../constants'
import { setBillingInfo } from '../../state/billing/reducer'
import type { AppDispatch } from '../../state/store'

export async function loadBillingInfo(
  isCurrent: () => boolean,
  dispatch: AppDispatch,
  onLoaded?: (subscribed: boolean) => void,
) {
  if (!isCurrent()) return
  try {
    const { data } = await axios.get(`${configs.SERVER_BASE_URL}/billing/info`)
    if (!isCurrent()) return
    dispatch(setBillingInfo({
      credits: data.credits,
      isSubscribed: data.subscribed,
      isEnterpriseCustomer: data.enterprise_customer || false,
      stripeCustomerId: data.stripe_customer_id,
      infoLoaded: true,
    }))
    if (isCurrent()) onLoaded?.(data.subscribed)
  } catch {
    if (isCurrent()) console.warn('Unable to load billing information')
  }
}
