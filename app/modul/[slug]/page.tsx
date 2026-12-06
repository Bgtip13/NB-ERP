import { allItems, slugOf } from '@/lib/modules';
import { notFound } from 'next/navigation';
import { ModuleRouter } from '@/components/module-router';

export function generateStaticParams() { return allItems.map(i => ({ slug: slugOf(i.label) })); }
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const item = allItems.find(i => slugOf(i.label) === slug);
  if (!item) notFound();
  return <ModuleRouter label={item.label} />;
}
