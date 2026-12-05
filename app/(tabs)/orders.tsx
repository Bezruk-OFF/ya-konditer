import { ScreenPlaceholder } from '@/ui/ScreenPlaceholder';

export default function OrdersScreen() {
    return (
        <ScreenPlaceholder
            title="Заказы"
            subtitle="Все заказы в одном месте: от нового до выданного."
            upcoming={[
                'Список заказов с фильтрами по статусу и периоду',
                'Поиск по имени клиента и телефону',
                'Карточка заказа: состав, стоимость, предоплата, остаток',
                'Кнопка «Новый заказ» — в два касания с любого экрана',
            ]}
        />
    );
}
