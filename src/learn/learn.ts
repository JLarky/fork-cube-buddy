import './learn.css'
import { back, t } from '../ui'

// The new lessons, built from scratch next to the old ones (lessons.ts and
// teach.ts). So far only the empty page at #learn.
export class Learn {
  readonly page = 'learn'

  snapshot(): Learn {
    return Object.assign(Object.create(Learn.prototype), this)
  }

  action(_action: string) {}

  render() {
    return `<section class="work learn">
      ${back('home')}
      <h2>Learn v2</h2>
      <p>${t('The new lessons are being built here.', 'Hier entstehen die neuen Lektionen.')}</p>
    </section>`
  }
}
