import { ScreenPlaceholder } from '@/ui/ScreenPlaceholder';

export default function ClientsScreen() {
    return (
        <ScreenPlaceholder
            title="Клиенты"
            subtitle="База постоянных клиентов, чтобы не терять заказы и вести историю."
            upcoming={[
                'Список клиентов с суммой и количеством заказов',
                'История заказов и заметки о вкусах клиента',
                'Адреса доставки с подъездом и этажом',
                'Признак физлицо или юрлицо для расчёта налога',
            ]}
        />
    );
}
