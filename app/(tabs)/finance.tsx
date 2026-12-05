import { ScreenPlaceholder } from '@/ui/ScreenPlaceholder';

export default function FinanceScreen() {
    return (
        <ScreenPlaceholder
            title="Финансы"
            subtitle="Понятная картина: сколько заработал, сколько ещё должны, что осталось на руки."
            upcoming={[
                'Выручка за период, получено, остаток к оплате',
                'Себестоимость, маржа и маржинальность по заказам',
                'Разделение выручки изделий и доставки',
                'Налог НПД 4% и 6%, расходы и чистая прибыль',
                'Экспорт заказов в CSV и полный бэкап в JSON',
            ]}
        />
    );
}
