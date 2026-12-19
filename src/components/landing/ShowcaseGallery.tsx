import { ArrowRight, Captions, Ratio, ScanSearch, PanelsTopLeft, SlidersHorizontal, Video, Download } from 'lucide-react';
import { ProductFrame } from './HeroProof';

export const SHOWCASE_ARCHIVE = '/media/showcase/release-polished.framely';
const campaign = '/media/showcase/campaign/feature-';

const features = [
  {
    title: 'Every detail, in focus.', Icon: ScanSearch, label: 'Zoom & cursor',
    copy: 'Review an automatic zoom suggestion, then bring small controls closer. Follow the cursor right to the frame rate setting.',
    asset: 'manual-zoom-cursor', poster: campaign + 'autozoom-suggested.webp', alt: 'Zoomed cursor selecting 30 fps', ids: ['autozoom', 'zoom'],
  },
  {
    title: 'Captions that feel natural.', Icon: Captions, label: 'Captions',
    copy: 'Generate captions on your device with an optional speech model. Change “overview” to “walkthrough” without recording another take.',
    asset: 'caption-edit', alt: 'Correcting the release walkthrough caption', ids: ['captions', 'on-device-captions'],
  },
  {
    title: 'Make it unmistakably yours.', Icon: PanelsTopLeft, label: 'Style & layout',
    copy: 'Choose a backdrop for your tutorial. Move your camera from the corner to a split view when it’s time to explain a step.',
    asset: 'camera-to-split', poster: '/media/studio-review.webp', alt: 'Studio styling and split camera layout', ids: ['looks', 'camera'],
  },
  {
    title: 'One recording. Every format.', Icon: Ratio, label: 'Aspect ratios',
    copy: 'Keep the full walkthrough in widescreen. Reframe the same edit for a vertical clip without losing your desktop layout.',
    asset: 'aspect-ratios', alt: 'Export panel in widescreen and portrait layouts', ids: ['formats'],
  },
];

export function ShowcaseGallery() {
  return <>
    <section className="story home-width" id="studio">
      <h2>From capture to creation.</h2>
      <ol id="example-audio-cleanup">
        {[
          { Icon: Video, title: 'Record', copy: 'Capture your screen as you walk through a release.' },
          { Icon: SlidersHorizontal, title: 'Refine', copy: 'Cut a pause, zoom in on a click and clean up the audio.' },
          { Icon: Download, title: 'Export', copy: 'Save your finished walkthrough as an MP4 or WebM.' },
        ].map(({ Icon, title, copy }, i) =>
          <li key={title} id={i === 1 ? 'example-timeline' : undefined}>
            <Icon size={28} aria-hidden="true" />
            <h3>{title}</h3><p>{copy}</p>
            {i < 2 && <ArrowRight className="step-arrow" aria-hidden="true" />}
          </li>)}
      </ol>
    </section>
    <section id="features" className="home-width" aria-label="Features">
      <span id="examples" />
      {features.map(({ title, label, copy, asset, poster, Icon, ids, alt }) =>
        <article key={asset}>
          <div>
            {ids.map(id => <span id={'example-' + id} key={id} />)}
            <div className="feature-label"><Icon size={19} />{label}</div>
            <h2>{title}</h2><p>{copy}</p>
          </div>
          <ProductFrame poster={poster || campaign + asset + '.webp'} video={campaign + asset + '.mp4'} description={alt} />
        </article>)}
    </section>
  </>;
}
