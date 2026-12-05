import Link from 'next/link';
import { getDictionary, type Locale } from '@/lib/i18n';
import { getStoreCatalog, type IStoreProduct } from '@/lib/storefront-products';
import { AmbientVideo } from './AmbientVideo';
import { NewsletterForm } from './NewsletterForm';

type RowKey = 'capsules' | 'beans' | 'arabic' | 'bestsellers';

const ROWS: Array<{ key: RowKey; pick: (p: IStoreProduct) => boolean; href: string }> = [
  { key: 'capsules', pick: (p) => p.categorySlugs.includes('coffee-capsules'), href: '?tab=capsules' },
  { key: 'beans', pick: (p) => p.categorySlugs.includes('coffee-beans'), href: '?tab=beans' },
  { key: 'arabic', pick: (p) => p.categorySlugs.includes('grinded'), href: '?tab=arabic' },
  // Real best sellers: only pieces that actually sold, most sold first
  { key: 'bestsellers', pick: (p) => p.soldCount > 0, href: '' },
];

/** "What are you looking for?": category rows with pack shots, an espresso video, and the newsletter form */
export async function ExploreSection({ locale }: { locale: Locale }) {
  const dict = getDictionary(locale);
  const t = dict.explore;
  const catalog = await getStoreCatalog(locale);
  const ROW_SIZE = 4;

  // Up to 4 per row, photographed products only: a product without a photo is left out
  // instead of showing a brand tile in its place. Best sellers are ordered by sales.
  const rows = ROWS.map((row) => {
    const inRow = catalog.filter((p) => row.pick(p) && p.hasPhotos && p.images[0]);
    if (row.key === 'bestsellers') inRow.sort((a, b) => b.soldCount - a.soldCount);
    return { ...row, products: inRow.slice(0, ROW_SIZE) };
  }).filter((row) => row.products.length > 0);

  return (
    <section className="explore" data-nav="page" aria-labelledby="explore-heading">
      <div className="explore-grid">
        <div className="explore-left">
          <h2 id="explore-heading" className="explore-eyebrow ui-caps" data-reveal>
            {t.eyebrow}
          </h2>
          <p className="explore-intro" data-reveal>
            {t.intro}
          </p>

          <ul className="explore-rows" data-reveal-group>
            {rows.map((row) => (
              <li key={row.key}>
                <Link href={`/${locale}${row.href}#catalog`} className="explore-row">
                  <span className="explore-row-label">{t.rows[row.key]}</span>
                  <span className="explore-thumbs">
                    {row.products.map((p) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        key={p.id}
                        src={p.images[0]}
                        alt={p.name}
                        title={p.name}
                        width={300}
                        height={300}
                        loading="lazy"
                        decoding="async"
                      />
                    ))}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div className="explore-media" role="img" aria-label={t.videoLabel}>
          <AmbientVideo
            className="explore-video"
            poster="/media/explore/espresso-poster.webp"
            sources={[
              { src: '/media/explore/espresso-840.mp4', media: '(max-width: 767px)' },
              { src: '/media/explore/espresso-1440.mp4' },
            ]}
          />
        </div>
      </div>

      <NewsletterForm locale={locale} />
    </section>
  );
}
