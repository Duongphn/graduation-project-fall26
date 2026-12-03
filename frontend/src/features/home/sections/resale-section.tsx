import { Tag } from 'lucide-react'
import { browseToysPath, PATHS, RESALE_TOYS_ANCHOR } from '../../../routes/paths'
import { SectionHeader } from '../components/section-header'
import { HOME_SECTION_GAP } from '../home-styles'
import { ToyGrid } from '../components/toy-grid'
import { resaleToysQuery } from '../home-queries'

export function ResaleSection() {
  return (
    <section id={RESALE_TOYS_ANCHOR} className={`home-container scroll-mt-24 ${HOME_SECTION_GAP}`} aria-labelledby="home-resale-title">
      <SectionHeader
        id="home-resale-title"
        title="Mua lại đồ cũ"
        highlight="giá tốt"
        subtitle="Đồ chơi còn tốt từ các gia đình, giá chỉ bằng một phần đồ mới"
        action={{ label: 'Xem tất cả', to: browseToysPath({ type: 'sell' }) }}
      />
      <ToyGrid
        query={resaleToysQuery}
        listingType="sell"
        empty={{
          icon: Tag,
          title: 'Chưa có đồ chơi bán lại',
          description: 'Đồ chơi còn tốt nhưng bé không chơi nữa? Đăng bán để đồ đến tay gia đình khác.',
          ctaLabel: 'Đăng bán đồ chơi',
          to: PATHS.newListing,
        }}
      />
    </section>
  )
}
